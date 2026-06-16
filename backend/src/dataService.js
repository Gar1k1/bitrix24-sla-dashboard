/**
 * Сервис данных v2 — поддерживает активные + архивные чаты
 *
 * Приоритеты получения данных:
 * 1. Если запрос только активных — берём из Битрикса (или кэша на 5 мин)
 * 2. Если включены закрытые — берём из БД (там накапливается история)
 * 3. Если оба — объединяем (закрытые из БД + активные из Битрикса/кэша)
 */

import { getBitrixClient } from './bitrix.js';
import { analyzeChat, isAllowedOperator } from './metrics.js';
import { cached } from './cache.js';
import { getChats as getChatsFromDb, getArchivedSessions } from './storage.js';

// Лёгкий кэш полного набора закрытых/архивных чатов (JSON.parse 300+ записей).
let allClosedCache = null;
let allClosedAt = 0;
const CLOSED_TTL_MS = 60 * 1000;

/**
 * Весь набор закрытых чатов (архив + закрытые из снимков), дедуп, только IT-операторы.
 * Кэшируется на 60с (без учёта периода).
 */
function getAllClosedChats() {
  if (allClosedCache && Date.now() - allClosedAt < CLOSED_TTL_MS) return allClosedCache;

  const archived = getArchivedSessions({});
  const legacy = getChatsFromDb({ includeActive: false, includeClosed: true });

  const seen = new Set();
  const out = [];
  // Архив уже импортирован только по IT-операторам — берём целиком
  for (const c of archived) {
    const k = `s:${c.sessionId}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  // Старые закрытые из снимков (до allowlist) — оставляем только с участием IT-оператора
  for (const c of legacy) {
    const k = c.sessionId ? `s:${c.sessionId}` : `c:${c.chatId}`;
    if (seen.has(k)) continue;
    if (!(c.operators || []).some(op => isAllowedOperator(op.id))) continue;
    seen.add(k);
    out.push(c);
  }

  allClosedCache = out;
  allClosedAt = Date.now();
  return out;
}

/**
 * Закрытые чаты за период. ВАЖНО: период применяется к ДАТЕ ЗАКРЫТИЯ (_closedAt),
 * чтобы «Сегодня» показывало чаты, закрытые сегодня (даже если созданы раньше).
 */
function getClosedChats({ from = null, to = null } = {}) {
  const all = getAllClosedChats();
  if (!from && !to) return all;

  const fromT = from ? new Date(from).getTime() : null;
  const toT = to ? new Date(to).getTime() : null;

  return all.filter(c => {
    const ref = c._closedAt || c.dateCreate;
    if (!ref) return false;
    const t = new Date(ref).getTime();
    if (isNaN(t)) return false;
    if (fromT !== null && t < fromT) return false;
    if (toT !== null && t > toT) return false;
    return true;
  });
}

/**
 * Получает свежие активные чаты из Битрикс24 с кэшем
 */
export async function getLiveActiveChats({ forceRefresh = false } = {}) {
  const cacheKey = 'live-active-chats';

  if (forceRefresh) {
    const { setCached } = await import('./cache.js');
    setCached(cacheKey, null, 0);
  }

  return cached(cacheKey, async () => {
    const client = getBitrixClient();
    console.log('[DATA] Загружаю активные чаты из Битрикс24...');
    const startTime = Date.now();

    const chats = await client.getAllLineChats();

    // Грузим сообщения чатов параллельно небольшими пачками — быстрее, чем последовательно,
    // и в пределах допустимых всплесков лимита Битрикс.
    const CONCURRENCY = 3;
    const analyzed = [];
    for (let i = 0; i < chats.length; i += CONCURRENCY) {
      const batch = chats.slice(i, i + CONCURRENCY);
      const results = await Promise.all(batch.map(async (chat) => {
        try {
          const { messages, users } = await client.getDialogMessagesWithUsers(chat.chat_id, 200);
          const result = analyzeChat(chat, messages, users);
          if (result) result._isActive = true;
          return result;
        } catch (e) {
          console.error(`[DATA] Чат ${chat.chat_id}:`, e.message);
          return null;
        }
      }));
      for (const r of results) if (r) analyzed.push(r);
    }

    console.log(`[DATA] Готово за ${Date.now() - startTime}мс — ${analyzed.length} чатов`);
    return analyzed;
  }, 5 * 60 * 1000);
}

/**
 * Главный метод — отдаёт чаты с учётом фильтров активности и периода
 *
 * @param {Object} options
 * @param {boolean} options.includeActive — включить активные (по умолчанию true)
 * @param {boolean} options.includeClosed — включить закрытые (по умолчанию false)
 * @param {Date} options.from — фильтр по дате создания (>= from)
 * @param {Date} options.to — фильтр по дате создания (<= to)
 * @param {boolean} options.forceRefresh — пропустить кэш
 */
export async function getAnalyzedChats({
  includeActive = true,
  includeClosed = false,
  from = null,
  to = null,
  forceRefresh = false
} = {}) {

  // ВАЖНО: активные чаты НЕ фильтруются по периоду — они актуальны
  // прямо сейчас независимо от даты создания (чат может висеть в работе неделями).
  // Фильтр по периоду применяется только к закрытым чатам (это история).

  // Если нужны только активные — отдаём все активные без фильтра по дате
  if (includeActive && !includeClosed) {
    return await getLiveActiveChats({ forceRefresh });
  }

  // Если нужны только закрытые — архив + закрытые снимков, с фильтром по периоду
  if (!includeActive && includeClosed) {
    return getClosedChats({ from, to });
  }

  // Оба — закрытые (с фильтром по дате) + все активные (без фильтра)
  if (includeActive && includeClosed) {
    // Закрытые (архив + снимки) — за выбранный период
    const fromDb = getClosedChats({ from, to });

    // Активные с самыми свежими данными — все, без фильтра по дате
    const liveActive = await getLiveActiveChats({ forceRefresh });

    // Мерж по chat_id (live данные имеют приоритет)
    const liveIds = new Set(liveActive.map(c => c.chatId));
    const merged = [
      ...liveActive,
      ...fromDb.filter(c => !liveIds.has(c.chatId))
    ];

    return merged;
  }

  // Если ничего не выбрано — пустой массив
  return [];
}

function filterByPeriod(chats, { from = null, to = null }) {
  if (!from && !to) return chats;

  const fromDate = from ? new Date(from) : null;
  const toDate = to ? new Date(to) : null;

  return chats.filter(chat => {
    if (!chat.dateCreate) return false;
    const d = chat.dateCreate instanceof Date ? chat.dateCreate : new Date(chat.dateCreate);
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  });
}

/**
 * Старая сигнатура — оставлена для совместимости
 */
export function filterChatsByPeriod(chats, { from = null, to = null } = {}) {
  return filterByPeriod(chats, { from, to });
}

/**
 * Преобразует period (today, week, ...) в дату начала
 */
export function periodToDateFrom(period) {
  const now = new Date();

  switch (period) {
    case 'today':
      return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    case 'week':
      return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    case 'month':
      return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    case '3m':
      return new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    case '6m':
      return new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000);
    case 'year':
      return new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
    case 'all':
      return null;
    default:
      return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  }
}
