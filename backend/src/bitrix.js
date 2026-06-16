import axios from 'axios';

/**
 * Клиент для Битрикс24 REST API (v4)
 *
 * Главное изменение v4:
 * getDialogMessages теперь возвращает И сообщения, И участников
 * (из поля "users" в ответе API). Это нужно чтобы определить
 * кто клиент (extranet:true) а кто оператор (type:user)
 */
class BitrixClient {
  constructor() {
    this.webhookUrl = process.env.BITRIX_WEBHOOK_URL;
    this.lineId = process.env.BITRIX_LINE_ID || '8';

    if (!this.webhookUrl) {
      throw new Error('BITRIX_WEBHOOK_URL не задан в .env');
    }

    const baseURL = this.webhookUrl.replace(/\/$/, '');
    this.client = axios.create({
      baseURL,
      timeout: 60000,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  async call(method, params = {}) {
    try {
      const response = await this.client.post(`/${method}.json`, params);
      return response.data;
    } catch (error) {
      if (error.response) {
        const errMsg = error.response.data?.error_description || error.message;
        console.error(`[Bitrix24] ${method} failed:`, errMsg);
        throw new Error(`${method}: ${errMsg}`);
      }
      throw error;
    }
  }

  async getOpenLines() {
    const data = await this.call('imopenlines.config.list.get');
    return data.result || [];
  }

  /**
   * Получить все активные чаты открытой линии из im.recent.list.
   *
   * ВАЖНО: im.recent.list — это «недавние» диалоги, отсортированные по свежести,
   * и при пагинации он может зацикленно отдавать одни и те же чаты с вечным hasMore=true.
   * Поэтому останавливаемся рано: как только подряд idle страниц не приносят НОВЫХ чатов
   * линии — выходим (а не делаем 50 бессмысленных запросов).
   */
  async getAllLineChats({ maxPages = 15, idleStreakLimit = 2 } = {}) {
    const allChats = [];
    const existingIds = new Set();
    let lastId = null;
    let page = 0;
    let totalSeen = 0;
    let idleStreak = 0;

    while (page < maxPages) {
      const params = { LIMIT: 50 };
      if (lastId) params.LAST_MESSAGE_ID = lastId;

      const data = await this.call('im.recent.list', params);
      const items = data.result?.items || [];
      if (items.length === 0) break;
      totalSeen += items.length;

      const lineChats = items.filter(item => {
        if (item.type !== 'chat') return false;
        const chat = item.chat;
        if (!chat || chat.type !== 'lines') return false;
        const parts = (chat.entity_id || '').split('|');
        if (parts[0] === 'network' && parts[1] === this.lineId) return true;
        if (parts[0] === this.lineId) return true;
        return false;
      });

      let addedThisPage = 0;
      for (const c of lineChats) {
        if (!existingIds.has(c.chat_id)) {
          allChats.push(c);
          existingIds.add(c.chat_id);
          addedThisPage++;
        }
      }

      // Ранний выход: страница не дала новых чатов линии
      idleStreak = addedThisPage === 0 ? idleStreak + 1 : 0;
      if (idleStreak >= idleStreakLimit) break;

      if (!data.result?.hasMore) break;
      const lastItem = items[items.length - 1];
      lastId = lastItem.last_id || lastItem.message?.id;
      if (!lastId) break;

      page++;
    }

    return allChats;
  }

  /**
   * Получить сообщения диалога ВМЕСТЕ с участниками
   * Возвращает { messages, users } — где users это карта id → user object
   */
  async getDialogMessagesWithUsers(dialogId, limit = 200) {
    const dId = String(dialogId).startsWith('chat') ? dialogId : `chat${dialogId}`;
    const data = await this.call('im.dialog.messages.get', {
      DIALOG_ID: dId,
      LIMIT: limit
    });

    const result = data.result || {};
    const messages = result.messages || [];

    // Превращаем users в карту id → данные
    const usersArr = result.users || [];
    const users = {};
    for (const u of usersArr) {
      users[u.id] = u;
    }

    return { messages, users };
  }

  /**
   * История одной сессии открытой линии по SESSION_ID.
   * Возвращает { chatId, lineId, name, messages[], users{}, voteHead } — сообщения именно
   * этой сессии (один chat_id может содержать много сессий одного клиента).
   * Формат сообщений приводится к виду im.dialog.messages.get (author_id/date/text/params),
   * чтобы их понимал analyzeChat. Параметры vote в этом методе в camelCase (imolVote…).
   */
  async getSessionHistory(sessionId) {
    const data = await this.call('imopenlines.session.history.get', { SESSION_ID: sessionId });
    const r = data.result || {};
    const chatId = r.chatId;
    const chatObj = (r.chat && chatId != null && r.chat[chatId]) || {};
    const entityId = chatObj.entityId || chatObj.entity_id || '';
    const lineId = entityId.split('|')[1] || null;

    const rawMessages = r.message ? Object.values(r.message) : [];
    const messages = rawMessages.map(m => ({
      id: m.id,
      author_id: m.author_id ?? m.senderId ?? m.senderid,
      date: m.date,
      text: m.text,
      params: m.params || {}
    }));

    // users может быть массивом или картой id→user — нормализуем в карту
    let users = {};
    if (Array.isArray(r.users)) {
      for (const u of r.users) users[u.id] = u;
    } else if (r.users && typeof r.users === 'object') {
      users = r.users;
    }

    return {
      chatId,
      lineId,
      name: chatObj.name || '',
      messages,
      users,
      voteHead: r.sessionVoteHead
    };
  }

  async batch(commands, halt = 0) {
    const data = await this.call('batch', { halt, cmd: commands });
    return data.result?.result || {};
  }
}

let instance = null;

export const getBitrixClient = () => {
  if (!instance) instance = new BitrixClient();
  return instance;
};

export default BitrixClient;
