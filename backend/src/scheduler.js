/**
 * Планировщик автоматических снимков
 *
 * Запускает collectSnapshot каждые SNAPSHOT_INTERVAL_MIN минут.
 * Также делает первый снимок через 30 секунд после старта.
 */

import { getBitrixClient } from './bitrix.js';
import { analyzeChat } from './metrics.js';
import { saveSnapshot, saveMessages } from './storage.js';

const SNAPSHOT_INTERVAL_MIN = parseInt(process.env.SNAPSHOT_INTERVAL_MIN || '5', 10);
const STARTUP_DELAY_MS = 30_000;

let isCollecting = false;
let timer = null;

/**
 * Один проход — забирает данные из Битрикса и сохраняет в БД
 */
export async function collectSnapshot() {
  if (isCollecting) {
    console.log('[Snapshot] Сбор уже идёт, пропускаю');
    return null;
  }

  isCollecting = true;
  const startedAt = Date.now();

  try {
    console.log(`[Snapshot] Начат сбор в ${new Date().toLocaleTimeString('ru-RU')}`);
    const client = getBitrixClient();

    const chats = await client.getAllLineChats();
    console.log(`[Snapshot] Загружено ${chats.length} чатов из Битрикс`);

    const analyzed = [];
    let savedMessages = 0;
    for (const chat of chats) {
      try {
        const { messages, users } = await client.getDialogMessagesWithUsers(chat.chat_id, 200);
        // Сохраняем переписку в БД — чтобы отдавать тексты быстро и для закрытых чатов
        savedMessages += saveMessages(chat.chat_id, messages, users);
        const result = analyzeChat(chat, messages, users);
        if (result) analyzed.push(result);
      } catch (e) {
        console.error(`[Snapshot] Ошибка чата ${chat.chat_id}:`, e.message);
      }
    }
    if (savedMessages) console.log(`[Snapshot] Сохранено сообщений в БД: ${savedMessages}`);

    const stats = saveSnapshot(analyzed);
    const duration = ((Date.now() - startedAt) / 1000).toFixed(1);

    console.log(
      `[Snapshot] Готово за ${duration}с — активных ${stats.active}, ` +
      `новых ${stats.newCount}, закрылось ${stats.closedCount}`
    );

    return stats;
  } catch (e) {
    console.error('[Snapshot] Ошибка сбора:', e.message);
    return null;
  } finally {
    isCollecting = false;
  }
}

/**
 * Запускает автоматический сбор по таймеру
 */
export function startScheduler() {
  console.log(`[Scheduler] Снимки каждые ${SNAPSHOT_INTERVAL_MIN} мин`);

  // Первый снимок через 30 сек (даём серверу нормально стартануть)
  setTimeout(() => {
    collectSnapshot();
  }, STARTUP_DELAY_MS);

  // Регулярные снимки
  const intervalMs = SNAPSHOT_INTERVAL_MIN * 60 * 1000;
  timer = setInterval(() => {
    collectSnapshot();
  }, intervalMs);
}

export function stopScheduler() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

export function isBusy() {
  return isCollecting;
}
