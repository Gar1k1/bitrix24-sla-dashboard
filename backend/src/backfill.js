/**
 * BACKFILL — импорт архивных диалогов открытой линии за 2026 из Excel-экспорта
 * Контакт-центра Битрикс24 («Список диалогов» → Экспорт в Excel).
 *
 * Источник списка: HTML-таблица .xls (Битрикс экспортирует именно её).
 * По колонке «№» (= SESSION_ID) дотягиваем переписку через imopenlines.session.history.get,
 * считаем наши SLA-метрики (рабочее время), берём время завершения и оценку клиента из Excel.
 *
 * Идемпотентно: уже импортированные сессии пропускаются (resume).
 *
 * Запуск:  node src/backfill.js [путь_к_xls] [--limit N] [--force]
 * Дефолтный путь: data/import/*.xls (берётся первый файл).
 */

import dotenv from 'dotenv';
dotenv.config();

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getBitrixClient } from './bitrix.js';
import { analyzeChat, formatSeconds } from './metrics.js';
import { workingSecondsBetween } from './worktime.js';
import { saveArchivedSession, saveMessages, hasArchivedSession, clearArchived } from './storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IMPORT_DIR = path.resolve(__dirname, '../data/import');
const REQUEST_DELAY_MS = 600; // ~1.6 req/s — в пределах лимита Битрикс

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------- Парсинг HTML-таблицы (.xls от Битрикс) ----------
function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}
function cellText(td) {
  return decodeEntities(td.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}
function parseHtmlTable(html) {
  const rows = [];
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = trRe.exec(html))) {
    const cells = [];
    const tdRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let c;
    while ((c = tdRe.exec(m[1]))) cells.push(cellText(c[1]));
    if (cells.length) rows.push(cells);
  }
  return rows;
}

function parseMoscow(s) {
  const m = s && s.match(/(\d{2})\.(\d{2})\.(\d{4})\D+(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const [, d, mo, y, h, mi, se] = m;
  // Москва = UTC+3 (без перехода на летнее время)
  const date = new Date(Date.UTC(+y, +mo - 1, +d, +h - 3, +mi, +(se || 0)));
  return isNaN(date) ? null : date;
}

function ratingFromExcel(v) {
  const s = String(v ?? '').trim();
  if (s === '5') return 'like';
  if (s === '1') return 'dislike';
  return null;
}

function findFile(arg) {
  if (arg && fs.existsSync(arg)) return arg;
  if (!fs.existsSync(IMPORT_DIR)) return null;
  const files = fs.readdirSync(IMPORT_DIR).filter(f => /\.xls$|\.xlsx$|\.html?$/i.test(f));
  return files.length ? path.join(IMPORT_DIR, files[0]) : null;
}

function colIndex(headers, ...names) {
  for (const name of names) {
    const i = headers.findIndex(h => h.toLowerCase() === name.toLowerCase());
    if (i >= 0) return i;
  }
  // частичное совпадение
  for (const name of names) {
    const i = headers.findIndex(h => h.toLowerCase().includes(name.toLowerCase()));
    if (i >= 0) return i;
  }
  return -1;
}

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const reset = args.includes('--reset');
  const limitArg = args.find(a => a.startsWith('--limit'));
  const limit = limitArg ? parseInt(limitArg.split('=')[1] || args[args.indexOf(limitArg) + 1], 10) : Infinity;
  const fileArg = args.find(a => !a.startsWith('--') && a !== String(limit));

  const file = findFile(fileArg);
  if (!file) {
    console.error(`❌ Не найден Excel-экспорт. Положите .xls в ${IMPORT_DIR} или укажите путь аргументом.`);
    process.exit(1);
  }
  console.log(`📄 Файл: ${file}`);

  const html = fs.readFileSync(file, 'utf8');
  const rows = parseHtmlTable(html);
  if (rows.length < 2) {
    console.error('❌ В файле не найдено строк таблицы.');
    process.exit(1);
  }

  const headers = rows[0];
  const idx = {
    id: colIndex(headers, '№'),
    status: colIndex(headers, 'Статус'),
    msgCount: colIndex(headers, 'Сообщений'),
    employee: colIndex(headers, 'Сотрудник'),
    created: colIndex(headers, 'Дата создания'),
    closed: colIndex(headers, 'Дата закрытия оператором', 'Дата закрытия', 'Дата последнего сообщения'),
    rating: colIndex(headers, 'Оценка клиента')
  };
  if (idx.id < 0) {
    console.error('❌ Не найдена колонка «№» (session id). Заголовки:', headers.join(' | '));
    process.exit(1);
  }
  console.log('🧭 Колонки:', JSON.stringify(idx));

  const data = rows.slice(1)
    .map(r => ({
      sessionId: parseInt(String(r[idx.id]).replace(/\D/g, ''), 10),
      status: idx.status >= 0 ? r[idx.status] : '',
      msgCount: idx.msgCount >= 0 ? parseInt(r[idx.msgCount], 10) || 0 : 0,
      employee: idx.employee >= 0 ? r[idx.employee] : '',
      dateCreate: idx.created >= 0 ? parseMoscow(r[idx.created]) : null,
      dateClose: idx.closed >= 0 ? parseMoscow(r[idx.closed]) : null,
      rating: idx.rating >= 0 ? ratingFromExcel(r[idx.rating]) : null
    }))
    .filter(r => r.sessionId);

  console.log(`📊 Сессий в файле: ${data.length}`);

  if (reset) {
    clearArchived();
    console.log('🧹 Архив очищен (--reset)');
  }

  const client = getBitrixClient();
  let imported = 0, skipped = 0, failed = 0, processed = 0, notOurs = 0;
  const startedAt = Date.now();

  for (const row of data) {
    if (processed >= limit) break;
    processed++;

    if (!force && hasArchivedSession(row.sessionId)) {
      skipped++;
      continue;
    }

    try {
      const hist = await client.getSessionHistory(row.sessionId);
      await sleep(REQUEST_DELAY_MS);

      const chatId = hist.chatId;
      const chat = analyzeChat(
        { chat_id: chatId, title: hist.name, sessionId: row.sessionId },
        hist.messages,
        hist.users
      );

      // Чат без участия IT-оператора (или пустой) — пропускаем, не храним
      if (!chat) {
        notOurs++;
        continue;
      }

      // Время решения: от создания до закрытия (из Excel) в рабочих часах
      const resolutionTime = row.dateCreate && row.dateClose
        ? workingSecondsBetween(row.dateCreate, row.dateClose)
        : null;

      const clientRating = row.rating || chat.clientRating || null;
      chat.sessionId = row.sessionId;
      chat.chatId = chatId;
      chat.clientRating = clientRating;
      if (!chat.dateCreate && row.dateCreate) chat.dateCreate = row.dateCreate;

      saveArchivedSession(chat, {
        lineId: hist.lineId,
        dateClose: row.dateClose,
        employee: row.employee,
        clientRating,
        resolutionTime
      });

      if (hist.messages?.length) {
        saveMessages(chatId, hist.messages, hist.users, row.sessionId);
      }

      imported++;
      if (imported % 20 === 0 || processed === data.length) {
        const pct = Math.round((processed / Math.min(limit, data.length)) * 100);
        console.log(`  …${pct}% — импортировано ${imported}, пропущено ${skipped}, ошибок ${failed} (сессия ${row.sessionId}, решение ${resolutionTime != null ? formatSeconds(resolutionTime) : '—'})`);
      }
    } catch (e) {
      failed++;
      console.warn(`  ⚠ сессия ${row.sessionId}: ${e.message}`);
      await sleep(REQUEST_DELAY_MS);
    }
  }

  const dur = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`\n✅ Готово за ${dur}с — импортировано ${imported}, пропущено ${skipped}, не IT-отдел ${notOurs}, ошибок ${failed}.`);
  process.exit(0);
}

main().catch(e => {
  console.error('Fatal:', e);
  process.exit(1);
});
