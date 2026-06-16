/**
 * Утилиты для работы с Битрикс24
 */

// Базовый URL портала (поднимается из webhook URL)
const BITRIX_PORTAL_URL = 'https://mirmagnitov.bitrix24.ru';

/**
 * Генерирует URL чата открытой линии в Битрикс24
 * Формат: https://<portal>/online/?IM_DIALOG=chat<chatId>
 */
export function getBitrixChatUrl(chatId) {
  if (!chatId) return null;
  return `${BITRIX_PORTAL_URL}/online/?IM_DIALOG=chat${chatId}`;
}

/**
 * URL профиля пользователя
 */
export function getBitrixUserUrl(userId) {
  if (!userId) return null;
  return `${BITRIX_PORTAL_URL}/company/personal/user/${userId}/`;
}
