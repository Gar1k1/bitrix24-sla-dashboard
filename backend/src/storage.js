/**
 * Хранилище данных SQLite
 *
 * Структура:
 * chats — все когда-либо виденные чаты с их последними метриками
 *   id (chatId), title, dateCreate, lastSeen, isActive, data (JSON)
 *
 * snapshots — журнал снимков для отладки и истории
 *   id, createdAt, totalChats, activeChats, archivedChats
 *
 * Логика:
 * - При каждом снимке сравниваем chat_id из API с теми что есть в БД
 * - Чаты которых нет в API → помечаем isActive=0 (закрыты)
 * - Чаты которые есть в API → обновляем data, isActive=1
 * - Новые чаты → добавляем
 */

import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { workingSecondsBetween } from './worktime.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_DIR = path.resolve(__dirname, '../data');
const DB_PATH = path.join(DB_DIR, 'sla.db');

if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Создаём таблицы
db.exec(`
  CREATE TABLE IF NOT EXISTS chats (
    chat_id       INTEGER PRIMARY KEY,
    title         TEXT,
    date_create   TEXT,
    date_last     TEXT,
    is_active     INTEGER DEFAULT 1,
    last_seen_at  TEXT,
    first_seen_at TEXT,
    closed_at     TEXT,
    client_rating TEXT,
    data          TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_chats_active ON chats(is_active);
  CREATE INDEX IF NOT EXISTS idx_chats_date ON chats(date_create);

  -- Архивные сессии открытой линии (история). Ключ — session_id, т.к. один chat_id
  -- переиспользуется под множество сессий одного клиента.
  CREATE TABLE IF NOT EXISTS archived_sessions (
    session_id        INTEGER PRIMARY KEY,
    chat_id           INTEGER,
    line_id           INTEGER,
    title             TEXT,
    date_create       TEXT,
    date_close        TEXT,
    employee          TEXT,
    client_rating     TEXT,            -- like | dislike | null
    resolution_seconds INTEGER,
    message_count     INTEGER,
    imported_at       TEXT,
    data              TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_arch_date ON archived_sessions(date_create);
  CREATE INDEX IF NOT EXISTS idx_arch_chat ON archived_sessions(chat_id);

  CREATE TABLE IF NOT EXISTS snapshots (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at    TEXT,
    total_chats   INTEGER,
    active_chats  INTEGER,
    new_chats     INTEGER,
    closed_chats  INTEGER,
    duration_ms   INTEGER,
    error         TEXT
  );

  -- Переписка: тексты сообщений по чатам (для скорости отдаём из БД, а не из Битрикса)
  CREATE TABLE IF NOT EXISTS messages (
    message_id   INTEGER PRIMARY KEY,
    chat_id      INTEGER NOT NULL,
    session_id   INTEGER,
    author_id    INTEGER,
    author_name  TEXT,
    author_role  TEXT,          -- client | operator | bot | unknown
    text         TEXT,
    message_date TEXT,
    created_at   TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, message_date);

  -- Произвольные настройки приложения (key → JSON value). Используется для порогов SLA.
  CREATE TABLE IF NOT EXISTS settings (
    key        TEXT PRIMARY KEY,
    value      TEXT,
    updated_at TEXT
  );
`);

// --- Лёгкие миграции для уже существующих БД (добавляем недостающие колонки) ---
function ensureColumn(table, column, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some(c => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    console.log(`[Storage] migration: added ${table}.${column}`);
  }
}
ensureColumn('chats', 'client_rating', 'TEXT');
ensureColumn('messages', 'session_id', 'INTEGER');

// Индекс по session_id создаём после миграции (колонка может появиться только что)
db.exec('CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, message_date)');

// Подготовленные запросы для скорости
const stmts = {
  selectChat: db.prepare('SELECT * FROM chats WHERE chat_id = ?'),
  selectAllActiveIds: db.prepare('SELECT chat_id FROM chats WHERE is_active = 1'),
  upsertChat: db.prepare(`
    INSERT INTO chats (chat_id, title, date_create, date_last, is_active, last_seen_at, first_seen_at, client_rating, data)
    VALUES (@chat_id, @title, @date_create, @date_last, 1, @last_seen_at, @first_seen_at, @client_rating, @data)
    ON CONFLICT(chat_id) DO UPDATE SET
      title        = excluded.title,
      date_create  = excluded.date_create,
      date_last    = excluded.date_last,
      is_active    = 1,
      last_seen_at = excluded.last_seen_at,
      closed_at    = NULL,
      client_rating = excluded.client_rating,
      data         = excluded.data
  `),
  markClosed: db.prepare(`
    UPDATE chats
    SET is_active = 0, closed_at = ?
    WHERE chat_id = ? AND is_active = 1
  `),
  selectChats: db.prepare(`
    SELECT * FROM chats
    WHERE (@includeActive = 1 AND is_active = 1)
       OR (@includeClosed = 1 AND is_active = 0)
    ORDER BY date_create DESC
  `),
  selectChatsByDateRange: db.prepare(`
    SELECT * FROM chats
    WHERE ((@includeActive = 1 AND is_active = 1)
        OR (@includeClosed = 1 AND is_active = 0))
      AND (@fromIso IS NULL OR date_create >= @fromIso)
      AND (@toIso IS NULL OR date_create <= @toIso)
    ORDER BY date_create DESC
  `),
  insertSnapshot: db.prepare(`
    INSERT INTO snapshots (created_at, total_chats, active_chats, new_chats, closed_chats, duration_ms, error)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `),
  selectRecentSnapshots: db.prepare(`
    SELECT * FROM snapshots ORDER BY id DESC LIMIT ?
  `),
  countChats: db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active,
      SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END) AS closed
    FROM chats
  `),
  upsertMessage: db.prepare(`
    INSERT INTO messages (message_id, chat_id, session_id, author_id, author_name, author_role, text, message_date, created_at)
    VALUES (@message_id, @chat_id, @session_id, @author_id, @author_name, @author_role, @text, @message_date, @created_at)
    ON CONFLICT(message_id) DO UPDATE SET
      session_id   = COALESCE(excluded.session_id, messages.session_id),
      author_name  = excluded.author_name,
      author_role  = excluded.author_role,
      text         = excluded.text,
      message_date = excluded.message_date
  `),
  selectMessages: db.prepare(`
    SELECT * FROM messages WHERE chat_id = ? ORDER BY message_date ASC, message_id ASC
  `),
  selectMessagesBySession: db.prepare(`
    SELECT * FROM messages WHERE session_id = ? ORDER BY message_date ASC, message_id ASC
  `),
  countMessages: db.prepare(`SELECT COUNT(*) AS n FROM messages WHERE chat_id = ?`),
  countMessagesBySession: db.prepare(`SELECT COUNT(*) AS n FROM messages WHERE session_id = ?`),
  selectSetting: db.prepare(`SELECT value FROM settings WHERE key = ?`),
  upsertSetting: db.prepare(`
    INSERT INTO settings (key, value, updated_at)
    VALUES (@key, @value, @updated_at)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `),
  selectArchivedSession: db.prepare('SELECT session_id FROM archived_sessions WHERE session_id = ?'),
  upsertArchivedSession: db.prepare(`
    INSERT INTO archived_sessions
      (session_id, chat_id, line_id, title, date_create, date_close, employee, client_rating, resolution_seconds, message_count, imported_at, data)
    VALUES
      (@session_id, @chat_id, @line_id, @title, @date_create, @date_close, @employee, @client_rating, @resolution_seconds, @message_count, @imported_at, @data)
    ON CONFLICT(session_id) DO UPDATE SET
      chat_id            = excluded.chat_id,
      line_id            = excluded.line_id,
      title              = excluded.title,
      date_create        = excluded.date_create,
      date_close         = excluded.date_close,
      employee           = excluded.employee,
      client_rating      = excluded.client_rating,
      resolution_seconds = excluded.resolution_seconds,
      message_count      = excluded.message_count,
      imported_at        = excluded.imported_at,
      data               = excluded.data
  `),
  selectArchivedByDateRange: db.prepare(`
    SELECT * FROM archived_sessions
    WHERE (@fromIso IS NULL OR date_create >= @fromIso)
      AND (@toIso IS NULL OR date_create <= @toIso)
    ORDER BY date_create DESC
  `),
  countArchived: db.prepare('SELECT COUNT(*) AS n FROM archived_sessions')
};

/**
 * Минимальное определение роли автора (дублирует логику metrics.getUserRole,
 * чтобы не тянуть metrics → worktime → settings → storage цикл при сохранении).
 */
function detectRole(user) {
  if (!user) return 'unknown';
  if (user.bot === true) return 'bot';
  if (user.extranet === true || user.type === 'extranet') return 'client';
  if (user.type === 'user' && !user.bot) return 'operator';
  return 'unknown';
}

function userName(user, id) {
  if (!user) return `#${id}`;
  return user.name || `${user.first_name || ''} ${user.last_name || ''}`.trim() || `#${id}`;
}

/**
 * Сохраняет переписку чата (тексты сообщений) в БД.
 * @param {number|string} chatId
 * @param {Array} messages — из im.dialog.messages.get / session.history.get
 * @param {Object} users — карта id → user (из того же ответа API)
 * @param {number|null} sessionId — id сессии (для архивных диалогов), иначе null
 */
export function saveMessages(chatId, messages, users = {}, sessionId = null) {
  if (!chatId || !Array.isArray(messages) || messages.length === 0) return 0;
  const now = new Date().toISOString();
  const cid = Number(chatId);
  const sid = sessionId != null ? Number(sessionId) : null;

  const run = db.transaction((items) => {
    let n = 0;
    for (const msg of items) {
      if (!msg || !msg.id) continue;
      const author = users[msg.author_id] || null;
      const date = msg.date ? new Date(msg.date) : null;
      stmts.upsertMessage.run({
        message_id: Number(msg.id),
        chat_id: cid,
        session_id: sid,
        author_id: msg.author_id ? Number(msg.author_id) : null,
        author_name: userName(author, msg.author_id),
        author_role: detectRole(author),
        text: typeof msg.text === 'string' ? msg.text : (msg.text == null ? '' : String(msg.text)),
        message_date: date && !isNaN(date) ? date.toISOString() : null,
        created_at: now
      });
      n++;
    }
    return n;
  });

  return run(messages);
}

function mapMessageRow(r) {
  return {
    id: r.message_id,
    chatId: r.chat_id,
    sessionId: r.session_id,
    authorId: r.author_id,
    authorName: r.author_name,
    authorRole: r.author_role,
    text: r.text,
    date: r.message_date
  };
}

/**
 * Отдаёт переписку чата из БД (по возрастанию даты).
 */
export function getMessages(chatId) {
  return stmts.selectMessages.all(Number(chatId)).map(mapMessageRow);
}

/**
 * Отдаёт переписку конкретной архивной сессии.
 */
export function getMessagesBySession(sessionId) {
  return stmts.selectMessagesBySession.all(Number(sessionId)).map(mapMessageRow);
}

export function countMessages(chatId) {
  return stmts.countMessages.get(Number(chatId))?.n || 0;
}

export function countMessagesBySession(sessionId) {
  return stmts.countMessagesBySession.get(Number(sessionId))?.n || 0;
}

/**
 * Низкоуровневый доступ к таблице settings (key → распарсенный JSON).
 */
export function getSetting(key) {
  const row = stmts.selectSetting.get(key);
  if (!row || row.value == null) return null;
  try {
    return JSON.parse(row.value);
  } catch {
    return null;
  }
}

export function setSetting(key, value) {
  stmts.upsertSetting.run({
    key,
    value: JSON.stringify(value),
    updated_at: new Date().toISOString()
  });
}

/**
 * Сохраняет снимок: апдейтит данные активных, помечает пропавшие закрытыми
 *
 * @param {Array} chats — массив проанализированных чатов из metrics.analyzeChat
 */
export function saveSnapshot(chats) {
  const startTime = Date.now();
  const now = new Date().toISOString();

  const seenIds = new Set();
  let newCount = 0;

  const upsert = db.transaction((items) => {
    for (const chat of items) {
      if (!chat || !chat.chatId) continue;
      const id = Number(chat.chatId);
      seenIds.add(id);

      const existing = stmts.selectChat.get(id);
      const isNew = !existing;
      if (isNew) newCount++;

      stmts.upsertChat.run({
        chat_id: id,
        title: chat.title || null,
        date_create: chat.dateCreate?.toISOString?.() || chat.dateCreate || null,
        date_last: chat.dateLastMessage?.toISOString?.() || chat.dateLastMessage || null,
        last_seen_at: now,
        first_seen_at: existing?.first_seen_at || now,
        client_rating: chat.clientRating || null,
        data: JSON.stringify(chat)
      });
    }
  });

  upsert(chats);

  // Помечаем закрытыми те, что были активны но больше не появились
  const previousActiveIds = stmts.selectAllActiveIds.all().map(r => r.chat_id);
  const closedNow = previousActiveIds.filter(id => !seenIds.has(id));

  const markClosed = db.transaction((ids) => {
    for (const id of ids) {
      stmts.markClosed.run(now, id);
    }
  });
  markClosed(closedNow);

  const duration = Date.now() - startTime;

  stmts.insertSnapshot.run(
    now,
    chats.length,
    seenIds.size,
    newCount,
    closedNow.length,
    duration,
    null
  );

  return {
    total: chats.length,
    active: seenIds.size,
    newCount,
    closedCount: closedNow.length,
    durationMs: duration
  };
}

/**
 * Получает чаты из БД с фильтрами
 *
 * @param {Object} options
 * @param {boolean} options.includeActive — включить активные чаты
 * @param {boolean} options.includeClosed — включить закрытые
 * @param {Date} options.from — от даты создания
 * @param {Date} options.to — до даты создания
 */
export function getChats({ includeActive = true, includeClosed = false, from = null, to = null } = {}) {
  const params = {
    includeActive: includeActive ? 1 : 0,
    includeClosed: includeClosed ? 1 : 0,
    fromIso: from ? new Date(from).toISOString() : null,
    toIso:   to   ? new Date(to).toISOString()   : null
  };

  const rows = stmts.selectChatsByDateRange.all(params);

  return rows.map(row => {
    try {
      const data = JSON.parse(row.data);
      // Восстанавливаем Date поля
      if (data.dateCreate) data.dateCreate = new Date(data.dateCreate);
      if (data.dateLastMessage) data.dateLastMessage = new Date(data.dateLastMessage);
      if (data.operators) {
        for (const op of data.operators) {
          if (op.joinedAt) op.joinedAt = new Date(op.joinedAt);
        }
      }
      // Добавляем флаги из БД
      data._isActive = row.is_active === 1;
      data._closedAt = row.closed_at;
      data._firstSeenAt = row.first_seen_at;
      data._lastSeenAt = row.last_seen_at;
      if (row.client_rating) data.clientRating = row.client_rating;

      // Время решения = от создания чата до закрытия, в рабочих часах.
      // Считается только для закрытых чатов (у активных решения ещё нет).
      if (row.is_active === 0 && row.closed_at && data.dateCreate) {
        const closed = new Date(row.closed_at);
        const created = data.dateCreate instanceof Date ? data.dateCreate : new Date(data.dateCreate);
        if (!isNaN(closed) && !isNaN(created) && closed > created) {
          data.resolutionTime = workingSecondsBetween(created, closed);
        } else {
          data.resolutionTime = null;
        }
      } else {
        data.resolutionTime = null;
      }

      return data;
    } catch (e) {
      console.error('[Storage] parse error for chat', row.chat_id, e.message);
      return null;
    }
  }).filter(Boolean);
}

// =========================================================
// АРХИВНЫЕ СЕССИИ (история открытой линии)
// =========================================================

/**
 * Уже импортирована ли сессия (для resume в backfill).
 */
export function hasArchivedSession(sessionId) {
  return !!stmts.selectArchivedSession.get(Number(sessionId));
}

/**
 * Сохраняет архивную сессию.
 * @param {Object} chat — проанализированный чат (analyzeChat) c полем sessionId
 * @param {Object} meta — { lineId, dateClose(Date|string), employee, clientRating, resolutionTime }
 */
export function saveArchivedSession(chat, meta = {}) {
  const sid = Number(chat.sessionId);
  if (!sid) throw new Error('saveArchivedSession: no sessionId');

  const dateCreate = chat.dateCreate?.toISOString?.() || chat.dateCreate || null;
  const dateClose = meta.dateClose?.toISOString?.() || meta.dateClose || null;

  stmts.upsertArchivedSession.run({
    session_id: sid,
    chat_id: chat.chatId != null ? Number(chat.chatId) : null,
    line_id: meta.lineId != null ? Number(meta.lineId) : null,
    title: chat.title || null,
    date_create: dateCreate,
    date_close: dateClose,
    employee: meta.employee || null,
    client_rating: meta.clientRating || chat.clientRating || null,
    resolution_seconds: meta.resolutionTime != null ? Math.round(meta.resolutionTime) : null,
    message_count: chat.messageCount != null ? Number(chat.messageCount) : null,
    imported_at: new Date().toISOString(),
    data: JSON.stringify(chat)
  });
}

/**
 * Архивные сессии за период (по дате создания). Возвращает проанализированные чаты
 * с восстановленными датами, флагами и временем решения.
 */
export function getArchivedSessions({ from = null, to = null } = {}) {
  const params = {
    fromIso: from ? new Date(from).toISOString() : null,
    toIso:   to   ? new Date(to).toISOString()   : null
  };
  const rows = stmts.selectArchivedByDateRange.all(params);

  return rows.map(row => {
    try {
      const data = JSON.parse(row.data);
      if (data.dateCreate) data.dateCreate = new Date(data.dateCreate);
      if (data.dateLastMessage) data.dateLastMessage = new Date(data.dateLastMessage);
      if (data.operators) {
        for (const op of data.operators) if (op.joinedAt) op.joinedAt = new Date(op.joinedAt);
      }
      data._isActive = false;
      data._archived = true;
      data._closedAt = row.date_close;
      data.sessionId = row.session_id;
      data.chatId = row.chat_id;
      data.clientRating = row.client_rating || data.clientRating || null;
      data.employee = row.employee || data.employee || null;
      data.resolutionTime = row.resolution_seconds != null ? row.resolution_seconds : null;
      return data;
    } catch (e) {
      console.error('[Storage] parse error for archived session', row.session_id, e.message);
      return null;
    }
  }).filter(Boolean);
}

/**
 * Очищает архив (для пере-импорта). Удаляет архивные сессии и их сообщения.
 */
export function clearArchived() {
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM messages WHERE session_id IS NOT NULL').run();
    db.prepare('DELETE FROM archived_sessions').run();
  });
  tx();
}

export function getStats() {
  const counts = stmts.countChats.get();
  const recentSnapshots = stmts.selectRecentSnapshots.all(10);
  const archived = stmts.countArchived.get()?.n || 0;
  return {
    counts: { ...counts, archived },
    recentSnapshots
  };
}

export default db;
