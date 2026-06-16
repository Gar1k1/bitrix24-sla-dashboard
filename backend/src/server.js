/**
 * SLA Dashboard API Server
 *
 * Endpoints:
 *   POST /api/auth/login           — авторизация
 *   GET  /api/sla/summary          — общая сводка
 *   GET  /api/sla/chats            — список чатов с операторами
 *   GET  /api/sla/chats/:id        — детали одного чата
 *   GET  /api/sla/operators        — сводка по операторам
 *   GET  /api/sla/dynamics         — динамика по дням
 *   GET  /api/sla/violations       — топ нарушений
 *   POST /api/sla/refresh          — принудительно обновить кэш
 *
 * Все endpoints кроме /auth/login требуют JWT токен
 */

import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config();

import {
  sortChats,
  aggregateOperators,
  calculateSummary,
  formatSeconds,
  isAllowedOperator
} from './metrics.js';
import { workingSecondsBetween, getWorkTimeConfig } from './worktime.js';
import {
  getAnalyzedChats,
  filterChatsByPeriod,
  periodToDateFrom
} from './dataService.js';
import { requireAuth, requireAdmin, createToken } from './auth.js';
import { getCacheStats } from './cache.js';
import { startScheduler, collectSnapshot, isBusy } from './scheduler.js';
import {
  getStats as getStorageStats,
  getMessages,
  getMessagesBySession,
  countMessages,
  saveMessages
} from './storage.js';
import { getSettings, updateSettings } from './settings.js';
import { getBitrixClient } from './bitrix.js';

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(cors({
  origin: process.env.CORS_ORIGIN?.split(',') || ['http://localhost:5173', 'http://localhost:3000'],
  credentials: true
}));

// Логирование запросов
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - start;
    const time = new Date().toISOString().replace('T', ' ').slice(0, 19);
    console.log(`${time} ${req.method} ${req.url} ${res.statusCode} ${ms}мс`);
  });
  next();
});

// =========================================================
// HEALTH CHECK
// =========================================================

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    cache: getCacheStats()
  });
});

// =========================================================
// АВТОРИЗАЦИЯ
// =========================================================

// Пользователи берём из .env (для MVP)
// USERS_JSON='[{"login":"admin","password":"admin123","role":"admin"}]'
const USERS = JSON.parse(process.env.USERS_JSON || '[{"login":"admin","password":"admin","role":"admin"},{"login":"viewer","password":"viewer","role":"viewer"}]');

app.post('/api/auth/login', (req, res) => {
  const { login, password } = req.body || {};

  if (!login || !password) {
    return res.status(400).json({ error: 'Login and password required' });
  }

  const user = USERS.find(u => u.login === login && u.password === password);
  if (!user) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const token = createToken({
    login: user.login,
    role: user.role
  });

  res.json({
    token,
    user: { login: user.login, role: user.role },
    expiresIn: '12h'
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// =========================================================
// HELPER: получить отфильтрованные чаты по query
// =========================================================

async function getFilteredChats(req) {
  const { from, to, period, operatorId } = req.query;

  // Парсим флаги активности из query
  // По умолчанию: активные включены, закрытые выключены
  const includeActive = req.query.includeActive !== '0' && req.query.includeActive !== 'false';
  const includeClosed = req.query.includeClosed === '1' || req.query.includeClosed === 'true';

  // Фильтр по периоду
  let dateFrom = null;
  let dateTo = null;

  if (from) {
    dateFrom = new Date(from);
  } else if (period && period !== 'all') {
    dateFrom = periodToDateFrom(period);
  }

  if (to) dateTo = new Date(to);

  const allChats = await getAnalyzedChats({
    includeActive,
    includeClosed,
    from: dateFrom,
    to: dateTo
  });

  // Фильтр по ответственному: показываем чаты, где выбранный оператор — ГЛАВНЫЙ
  // (operators[0], отсортированы по числу сообщений), а не просто участвовал.
  let result = allChats;
  if (operatorId) {
    result = allChats.filter(c =>
      c.operators[0] && String(c.operators[0].id) === String(operatorId)
    );
  }

  return {
    chats: sortChats(result),
    period: { from: dateFrom, to: dateTo, type: period || 'custom' },
    filters: { includeActive, includeClosed }
  };
}

// =========================================================
// SLA ENDPOINTS
// =========================================================

/**
 * GET /api/sla/summary
 * Общая сводка по чатам за период
 */
app.get('/api/sla/summary', requireAuth, async (req, res) => {
  try {
    const { chats, period } = await getFilteredChats(req);
    const summary = calculateSummary(chats);

    res.json({
      period,
      summary,
      generatedAt: new Date().toISOString()
    });
  } catch (e) {
    console.error('[/api/sla/summary]', e);
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /api/sla/chats
 * Список чатов с разбивкой по операторам
 */
app.get('/api/sla/chats', requireAuth, async (req, res) => {
  try {
    const { chats, period } = await getFilteredChats(req);

    // Пагинация
    const page = parseInt(req.query.page || '1', 10);
    const pageSize = Math.min(parseInt(req.query.pageSize || '50', 10), 200);
    const totalCount = chats.length;
    const totalPages = Math.ceil(totalCount / pageSize);
    const offset = (page - 1) * pageSize;
    const pageChats = chats.slice(offset, offset + pageSize);

    res.json({
      period,
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages
      },
      chats: pageChats,
      generatedAt: new Date().toISOString()
    });
  } catch (e) {
    console.error('[/api/sla/chats]', e);
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /api/sla/chats/:id
 * Детали одного чата (ищем сначала среди активных, потом в БД)
 */
app.get('/api/sla/chats/:id', requireAuth, async (req, res) => {
  try {
    const id = String(req.params.id);

    // Сначала среди активных + закрытых
    const all = await getAnalyzedChats({ includeActive: true, includeClosed: true });
    const chat = all.find(c => String(c.chatId) === id);

    if (!chat) {
      return res.status(404).json({ error: 'Chat not found' });
    }

    res.json({ chat });
  } catch (e) {
    console.error('[/api/sla/chats/:id]', e);
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /api/sla/chats/:id/messages
 * Переписка чата. Сначала из БД (быстро), при отсутствии — подгружаем из Битрикса и сохраняем.
 */
app.get('/api/sla/chats/:id/messages', requireAuth, async (req, res) => {
  try {
    const id = String(req.params.id);
    let messages = getMessages(id);

    if (!messages.length) {
      // В БД пусто (например, активный чат, ещё не попавший в снимок) — тянем из Битрикса
      try {
        const client = getBitrixClient();
        const { messages: raw, users } = await client.getDialogMessagesWithUsers(id, 200);
        saveMessages(id, raw, users);
        messages = getMessages(id);
      } catch (e) {
        console.warn(`[/chats/:id/messages] live fetch failed for ${id}:`, e.message);
      }
    }

    res.json({ chatId: id, count: messages.length, messages });
  } catch (e) {
    console.error('[/api/sla/chats/:id/messages]', e);
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /api/sla/sessions/:sessionId/messages
 * Переписка конкретной архивной сессии (хранится по session_id, т.к. chat_id переиспользуется).
 */
app.get('/api/sla/sessions/:sessionId/messages', requireAuth, async (req, res) => {
  try {
    const sessionId = String(req.params.sessionId);
    const messages = getMessagesBySession(sessionId);
    res.json({ sessionId, count: messages.length, messages });
  } catch (e) {
    console.error('[/api/sla/sessions/:id/messages]', e);
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /api/sla/communications
 * Плоская таблица коммуникаций: по строке на чат —
 * коммуникация (чат), ответственный (главный оператор), пользователь (кто написал / клиент).
 */
app.get('/api/sla/communications', requireAuth, async (req, res) => {
  try {
    const { chats, period } = await getFilteredChats(req);

    const page = parseInt(req.query.page || '1', 10);
    const pageSize = Math.min(parseInt(req.query.pageSize || '50', 10), 200);
    const totalCount = chats.length;
    const totalPages = Math.ceil(totalCount / pageSize);
    const offset = (page - 1) * pageSize;

    const rows = chats.slice(offset, offset + pageSize).map(chat => {
      // Ответственный = оператор с наибольшим числом сообщений (operators уже отсортированы)
      const responsible = chat.operators[0] || null;
      return {
        chatId: chat.chatId,
        sessionId: chat.sessionId ?? null,
        communication: chat.title || `Чат #${chat.chatId}`,
        responsible: responsible
          ? { id: responsible.id, name: responsible.name, avatar: responsible.avatar }
          : (chat.employee ? { id: null, name: chat.employee, avatar: null } : null),
        client: chat.client ? { id: chat.client.id, name: chat.client.name, avatar: chat.client.avatar } : null,
        clientRating: chat.clientRating || null,
        isActive: chat._isActive !== false,
        dateCreate: chat.dateCreate,
        lastMessageAt: chat.dateLastMessage,
        messageCount: chat.messageCount,
        slaPercent: chat.overallStats.slaPercent,
        firstAnswerSeconds: chat.overallStats.timeToFirstOperator,
        firstAnswerFormatted: chat.overallStats.timeToFirstOperatorFormatted,
        resolutionSeconds: typeof chat.resolutionTime === 'number' ? chat.resolutionTime : null
      };
    });

    res.json({
      period,
      pagination: { page, pageSize, totalCount, totalPages },
      rows,
      generatedAt: new Date().toISOString()
    });
  } catch (e) {
    console.error('[/api/sla/communications]', e);
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /api/sla/responsibles
 * Уникальный список операторов (для фильтра «Ответственный»), по активным + закрытым.
 */
app.get('/api/sla/responsibles', requireAuth, async (req, res) => {
  try {
    const chats = await getAnalyzedChats({ includeActive: true, includeClosed: true });
    const map = new Map();
    for (const c of chats) {
      for (const op of (c.operators || [])) {
        if (!isAllowedOperator(op.id)) continue;
        const id = String(op.id);
        if (!map.has(id)) map.set(id, { id: op.id, name: op.name, avatar: op.avatar || null });
      }
    }
    const operators = [...map.values()].sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru'));
    res.json({ operators });
  } catch (e) {
    console.error('[/api/sla/responsibles]', e);
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /api/sla/operators
 * Сводка по операторам (агрегация по всем чатам)
 */
app.get('/api/sla/operators', requireAuth, async (req, res) => {
  try {
    const { chats, period } = await getFilteredChats(req);
    const operators = aggregateOperators(chats);

    res.json({
      period,
      operators,
      generatedAt: new Date().toISOString()
    });
  } catch (e) {
    console.error('[/api/sla/operators]', e);
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /api/sla/dynamics
 * Динамика по дням
 * Query: ?group=day|week|month
 */
app.get('/api/sla/dynamics', requireAuth, async (req, res) => {
  try {
    const { chats, period } = await getFilteredChats(req);
    const groupBy = req.query.group || 'day';

    // Группируем чаты по дням
    const groups = {};
    for (const chat of chats) {
      if (!chat.dateCreate) continue;

      const d = new Date(chat.dateCreate);
      let key;

      if (groupBy === 'day') {
        key = d.toISOString().slice(0, 10);
      } else if (groupBy === 'week') {
        const dayOfWeek = d.getDay() || 7;
        const monday = new Date(d);
        monday.setDate(d.getDate() - dayOfWeek + 1);
        key = monday.toISOString().slice(0, 10);
      } else if (groupBy === 'month') {
        key = d.toISOString().slice(0, 7);
      } else {
        key = d.toISOString().slice(0, 10);
      }

      if (!groups[key]) groups[key] = [];
      groups[key].push(chat);
    }

    const dynamics = Object.entries(groups)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, dayChats]) => {
        const summary = calculateSummary(dayChats);
        return {
          date,
          totalChats: summary.totalChats,
          totalAnswers: summary.totalAnswers,
          withinSla: summary.totalWithinSla,
          violations: summary.totalViolations,
          slaPercent: summary.slaPercent
        };
      });

    res.json({
      period,
      groupBy,
      dynamics,
      generatedAt: new Date().toISOString()
    });
  } catch (e) {
    console.error('[/api/sla/dynamics]', e);
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /api/sla/violations
 * Топ нарушений SLA
 */
app.get('/api/sla/violations', requireAuth, async (req, res) => {
  try {
    const { chats, period } = await getFilteredChats(req);
    const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);

    // Собираем все ответы с нарушениями
    const violations = [];
    for (const chat of chats) {
      for (const op of chat.operators) {
        if (op.violations === 0) continue;

        violations.push({
          chatId: chat.chatId,
          chatTitle: chat.title,
          chatDate: chat.dateCreate,
          clientName: chat.client?.name || '—',
          operatorId: op.id,
          operatorName: op.name,
          violations: op.violations,
          maxAnswer: op.maxAnswer,
          maxAnswerFormatted: op.maxAnswerFormatted,
          avgAnswer: op.avgAnswer,
          avgAnswerFormatted: op.avgAnswerFormatted,
          slaPercent: op.slaPercent
        });
      }
    }

    violations.sort((a, b) => b.violations - a.violations);

    res.json({
      period,
      violations: violations.slice(0, limit),
      total: violations.length,
      generatedAt: new Date().toISOString()
    });
  } catch (e) {
    console.error('[/api/sla/violations]', e);
    res.status(500).json({ error: e.message });
  }
});

/**
 * POST /api/sla/refresh
 * Принудительно обновить кэш активных чатов
 */
app.post('/api/sla/refresh', requireAuth, async (req, res) => {
  try {
    const chats = await getAnalyzedChats({ forceRefresh: true, includeActive: true, includeClosed: false });
    res.json({
      ok: true,
      message: 'Cache refreshed',
      chatsLoaded: chats.length,
      generatedAt: new Date().toISOString()
    });
  } catch (e) {
    console.error('[/api/sla/refresh]', e);
    res.status(500).json({ error: e.message });
  }
});

/**
 * POST /api/sla/snapshot
 * Принудительно собрать снимок (как делает планировщик)
 */
app.post('/api/sla/snapshot', requireAuth, async (req, res) => {
  if (isBusy()) {
    return res.status(409).json({ error: 'Snapshot already in progress' });
  }
  try {
    const stats = await collectSnapshot();
    res.json({ ok: true, stats });
  } catch (e) {
    console.error('[/api/sla/snapshot]', e);
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /api/sla/storage
 * Статистика хранилища (количество чатов, последние снимки)
 */
app.get('/api/sla/storage', requireAuth, async (req, res) => {
  try {
    const stats = getStorageStats();
    res.json(stats);
  } catch (e) {
    console.error('[/api/sla/storage]', e);
    res.status(500).json({ error: e.message });
  }
});

/**
 * GET /api/sla/config
 * Получить конфигурацию SLA (для frontend) — три порога + рабочее время
 */
app.get('/api/sla/config', requireAuth, async (req, res) => {
  const { thresholds } = getSettings();
  res.json({
    thresholds: {
      firstAnswer: thresholds.firstAnswer,
      firstAnswerFormatted: formatSeconds(thresholds.firstAnswer),
      avgAnswer: thresholds.avgAnswer,
      avgAnswerFormatted: formatSeconds(thresholds.avgAnswer),
      resolution: thresholds.resolution,
      resolutionFormatted: formatSeconds(thresholds.resolution)
    },
    // Совместимость со старым фронтом
    slaThreshold: thresholds.avgAnswer,
    slaThresholdFormatted: formatSeconds(thresholds.avgAnswer),
    timeMode: process.env.SLA_TIME_MODE || 'working',
    lineId: process.env.BITRIX_LINE_ID || '8',
    workTime: getWorkTimeConfig()
  });
});

/**
 * GET /api/sla/settings
 * Текущие настройки SLA (пороги + рабочее время)
 */
app.get('/api/sla/settings', requireAuth, async (req, res) => {
  const settings = getSettings();
  res.json({
    ...settings,
    thresholdsFormatted: {
      firstAnswer: formatSeconds(settings.thresholds.firstAnswer),
      avgAnswer: formatSeconds(settings.thresholds.avgAnswer),
      resolution: formatSeconds(settings.thresholds.resolution)
    },
    canEdit: req.user?.role === 'admin'
  });
});

/**
 * PUT /api/sla/settings
 * Обновить настройки SLA — только admin
 */
app.put('/api/sla/settings', requireAuth, requireAdmin, async (req, res) => {
  try {
    const updated = updateSettings(req.body || {});
    res.json({ ok: true, settings: updated });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// =========================================================
// 404
// =========================================================
app.use((req, res) => {
  res.status(404).json({ error: 'Not found', path: req.path });
});

// =========================================================
// START
// =========================================================
app.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('╔════════════════════════════════════════════════════════╗');
  console.log('║  SLA Dashboard Backend API                             ║');
  console.log(`║  Listening on http://localhost:${PORT}                    ║`);
  console.log(`║  Environment: ${(process.env.NODE_ENV || 'development').padEnd(40)} ║`);
  console.log('╠════════════════════════════════════════════════════════╣');
  console.log('║  Auth:                                                 ║');
  console.log('║    POST /api/auth/login                                ║');
  console.log('║    GET  /api/auth/me                                   ║');
  console.log('║  SLA Data:                                             ║');
  console.log('║    GET  /api/sla/summary                               ║');
  console.log('║    GET  /api/sla/chats                                 ║');
  console.log('║    GET  /api/sla/chats/:id                             ║');
  console.log('║    GET  /api/sla/chats/:id/messages                    ║');
  console.log('║    GET  /api/sla/communications                        ║');
  console.log('║    GET  /api/sla/operators                             ║');
  console.log('║    GET  /api/sla/dynamics                              ║');
  console.log('║    GET  /api/sla/violations                            ║');
  console.log('║    GET  /api/sla/config                                ║');
  console.log('║    GET  /api/sla/settings                              ║');
  console.log('║    PUT  /api/sla/settings           (admin)            ║');
  console.log('║    GET  /api/sla/storage                               ║');
  console.log('║    POST /api/sla/refresh                               ║');
  console.log('║    POST /api/sla/snapshot                              ║');
  console.log('║  Other:                                                ║');
  console.log('║    GET  /health                                        ║');
  console.log('╚════════════════════════════════════════════════════════╝');
  console.log('');
  console.log('Тестовые пользователи (из .env):');
  for (const u of USERS) {
    console.log(`  ${u.login} / ${u.password} [${u.role}]`);
  }
  console.log('');

  // Запускаем автоматический сбор снимков
  startScheduler();
});
