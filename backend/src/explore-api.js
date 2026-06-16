/**
 * ИССЛЕДОВАНИЕ API
 * Пробуем разные методы получения сессий открытой линии
 */

import dotenv from 'dotenv';
dotenv.config();

import { getBitrixClient } from './bitrix.js';

const client = getBitrixClient();

async function tryMethod(method, params, description) {
  console.log(`\n━━━ ${description} ━━━`);
  console.log(`Method: ${method}`);
  console.log(`Params: ${JSON.stringify(params)}`);
  try {
    const result = await client.call(method, params);
    console.log('✅ SUCCESS:');
    // Выводим первые 2000 символов чтобы увидеть структуру
    const json = JSON.stringify(result, null, 2);
    console.log(json.slice(0, 2000));
    if (json.length > 2000) console.log('... (обрезано)');
    return result;
  } catch (error) {
    console.log(`❌ ERROR: ${error.message}`);
    return null;
  }
}

async function main() {
  console.log('═══ ИССЛЕДОВАНИЕ API BITRIX24 ═══');
  console.log(`Webhook: ${process.env.BITRIX_WEBHOOK_URL}`);
  console.log(`Line ID: ${process.env.BITRIX_LINE_ID}`);

  // Метод 1: попробовать получить чаты по open line
  await tryMethod(
    'imopenlines.session.history.get',
    { SESSION_ID: 1 },
    'История по SESSION_ID=1'
  );

  // Метод 2: попробовать через im.recent.list — недавние чаты
  await tryMethod(
    'im.recent.list',
    { LIMIT: 5 },
    'im.recent.list (если метод доступен)'
  );

  // Метод 3: получить диалог по ID
  await tryMethod(
    'imopenlines.dialog.get',
    { DIALOG_ID: 'chat1' },
    'imopenlines.dialog.get (тест)'
  );

  // Метод 4: попробуем revision
  await tryMethod(
    'imopenlines.revision.get',
    {},
    'imopenlines.revision.get'
  );

  // Метод 5: список конфигов линий — для сравнения
  await tryMethod(
    'imopenlines.config.list.get',
    { LIMIT: 1 },
    'imopenlines.config.list.get (известно что работает)'
  );

  // Метод 6: получить чаты через im.dialog.messages.get
  await tryMethod(
    'im.dialog.messages.get',
    { DIALOG_ID: 'chat1', LIMIT: 1 },
    'im.dialog.messages.get'
  );

  // Метод 7: проверим getlastid CRM chat
  await tryMethod(
    'imopenlines.crm.chat.getlastid',
    {},
    'imopenlines.crm.chat.getlastid'
  );

  console.log('\n═══ ИССЛЕДОВАНИЕ ЗАВЕРШЕНО ═══');
}

main().catch(e => {
  console.error('Fatal:', e);
  process.exit(1);
});
