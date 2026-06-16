/**
 * ТЕСТОВЫЙ СКРИПТ v4
 *
 * Новая структура:
 * - Каждый чат с разбивкой по операторам
 * - Сортировка: дата → сообщения → нарушения
 * - Сводка по операторам (агрегация)
 * - Общая статистика
 */

import dotenv from 'dotenv';
dotenv.config();

import { getBitrixClient } from './bitrix.js';
import {
  analyzeChat,
  sortChats,
  aggregateOperators,
  calculateSummary,
  formatSeconds
} from './metrics.js';

const log = {
  info: (msg) => console.log(`\x1b[36m[INFO]\x1b[0m ${msg}`),
  ok: (msg) => console.log(`\x1b[32m[OK]\x1b[0m ${msg}`),
  warn: (msg) => console.log(`\x1b[33m[WARN]\x1b[0m ${msg}`),
  err: (msg) => console.log(`\x1b[31m[ERR]\x1b[0m ${msg}`),
  section: (msg) => console.log(`\n\x1b[1m\x1b[35m═══ ${msg} ═══\x1b[0m\n`)
};

function formatDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit'
  });
}

async function main() {
  log.section('SLA DASHBOARD — TEST v4');
  log.info(`Режим: ${process.env.SLA_TIME_MODE || 'working'} time`);
  log.info(`SLA: ${process.env.SLA_THRESHOLD_SECONDS || '900'} сек = 15 мин`);

  const client = getBitrixClient();

  // ШАГ 1: Загружаем чаты
  log.section('ЗАГРУЗКА ЧАТОВ');
  log.info(`Линия ID=${process.env.BITRIX_LINE_ID}...`);
  const chats = await client.getAllLineChats({ maxPages: 50 });
  log.ok(`Загружено ${chats.length} чатов`);

  if (chats.length === 0) {
    log.warn('Чатов нет');
    return;
  }

  // ШАГ 2: Анализируем каждый чат
  log.section('АНАЛИЗ ЧАТОВ');
  log.info(`Загружаю сообщения и анализирую (это займёт время)...`);

  const analyzedChats = [];
  let processed = 0;
  let errors = 0;

  for (const chat of chats) {
    try {
      const { messages, users } = await client.getDialogMessagesWithUsers(chat.chat_id, 200);
      const analyzed = analyzeChat(chat, messages, users);
      if (analyzed) analyzedChats.push(analyzed);
      processed++;

      if (processed % 25 === 0) {
        log.info(`  ${processed}/${chats.length}...`);
      }
    } catch (e) {
      errors++;
    }
  }

  log.ok(`Проанализировано: ${analyzedChats.length}, ошибок: ${errors}`);

  // ШАГ 3: Сортируем чаты
  const sortedChats = sortChats(analyzedChats);

  // ШАГ 4: Общая сводка
  log.section('ОБЩАЯ СВОДКА');
  const summary = calculateSummary(sortedChats);

  console.log(`📊 Всего чатов:             ${summary.totalChats}`);
  console.log(`👥 Уникальных операторов:   ${summary.uniqueOperators}`);
  console.log(`💬 Всего ответов:           ${summary.totalAnswers}`);
  console.log(`✅ В рамках SLA:            ${summary.totalWithinSla}`);
  console.log(`⚠️  Нарушений SLA:          ${summary.totalViolations}`);
  console.log(`🎯 SLA порог:               ${summary.slaThresholdFormatted}`);
  console.log(`📈 Общий % SLA:             ${summary.slaPercent}%`);
  console.log('');
  console.log(`⏰ Учёт:                    ${summary.workTime.workDays} ${summary.workTime.workStartHour}:00-${summary.workTime.workEndHour}:00 ${summary.workTime.timezone}`);

  // ШАГ 5: Сводка по операторам
  log.section('СВОДКА ПО ОПЕРАТОРАМ');
  const operators = aggregateOperators(sortedChats);

  console.log(
    'Оператор'.padEnd(28) +
    'Чатов'.padEnd(10) +
    'Ответов'.padEnd(12) +
    'Ср.ответ'.padEnd(18) +
    'SLA %'
  );
  console.log('─'.repeat(85));
  for (const op of operators.slice(0, 15)) {
    const name = (op.name || '—').slice(0, 26).padEnd(28);
    const chatsCount = String(op.chatsCount).padEnd(10);
    const answers = String(op.totalAnswers).padEnd(12);
    const avg = op.avgAnswerFormatted.padEnd(18);
    const sla = `${op.slaPercent}% (${op.withinSla}/${op.totalAnswers})`;
    console.log(`${name}${chatsCount}${answers}${avg}${sla}`);
  }

  // ШАГ 6: Первые 5 чатов в деталях
  log.section('ПЕРВЫЕ 5 ЧАТОВ (новые сверху)');

  for (let i = 0; i < Math.min(5, sortedChats.length); i++) {
    const c = sortedChats[i];

    console.log('\n┌─────────────────────────────────────────────────────────────────────');
    console.log(`│ ЧАТ #${c.chatId}: ${c.title}`);
    console.log('├─────────────────────────────────────────────────────────────────────');
    console.log(`│ Клиент:       ${c.client?.name || '—'}`);
    console.log(`│ Создан:       ${formatDate(c.dateCreate)}`);
    console.log(`│ Сообщений:    ${c.messageCount}`);
    console.log(`│ Операторов:   ${c.operators.length}`);
    console.log(`│ SLA чата:     ${c.overallStats.slaPercent}% (нарушений: ${c.overallStats.totalViolations})`);
    console.log('├─ ОПЕРАТОРЫ В ЧАТЕ ─────────────────────────────────────────────────');

    for (const op of c.operators) {
      console.log(`│   ▸ ${op.name}`);
      console.log(`│     Подключился: ${formatDate(op.joinedAt)}`);
      console.log(`│     Сообщений:   ${op.totalMessages}, Ответов: ${op.totalAnswers}`);
      console.log(`│     Ср.ответ:    ${op.avgAnswerFormatted}, Макс: ${op.maxAnswerFormatted}`);
      console.log(`│     SLA:         ${op.slaPercent}% (${op.withinSla}/${op.totalAnswers}), нарушений: ${op.violations}`);
    }
    console.log('└─────────────────────────────────────────────────────────────────────');
  }

  // ШАГ 7: Топ чатов с нарушениями
  log.section('ТОП-10 ЧАТОВ ПО НАРУШЕНИЯМ SLA');
  const violatedChats = [...sortedChats]
    .filter(c => c.overallStats.totalViolations > 0)
    .sort((a, b) => b.overallStats.totalViolations - a.overallStats.totalViolations)
    .slice(0, 10);

  if (violatedChats.length === 0) {
    log.ok('Чатов с нарушениями нет!');
  } else {
    console.log(
      'Чат'.padEnd(40) +
      'Нарушений'.padEnd(12) +
      'Операторы'
    );
    console.log('─'.repeat(85));
    for (const c of violatedChats) {
      const title = (c.title || '—').slice(0, 38).padEnd(40);
      const v = String(c.overallStats.totalViolations).padEnd(12);
      const ops = c.operators.map(o => o.name).join(', ').slice(0, 40);
      console.log(`${title}${v}${ops}`);
    }
  }

  log.section('ТЕСТ ЗАВЕРШЁН ✅');
}

main().catch(error => {
  log.err('Ошибка выполнения:');
  console.error(error);
  process.exit(1);
});
