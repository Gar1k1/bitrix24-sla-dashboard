/**
 * РАСЧЁТ SLA МЕТРИК — v4
 *
 * Новая логика:
 * 1. Для каждого чата отдельно
 * 2. В каждом чате — отдельные метрики для каждого оператора
 * 3. Подключение оператора = его первое сообщение в чате
 * 4. Время первого ответа оператора = от подключения до его первого ответа
 * 5. Время следующих ответов = от последнего сообщения клиента до его ответа
 * 6. Боты исключаются полностью (bot:true)
 * 7. Системные сообщения (author_id=0) исключаются
 */

import { workingSecondsBetween, getWorkTimeConfig } from './worktime.js';
import { getSettings } from './settings.js';

const TIME_MODE = process.env.SLA_TIME_MODE || 'working';

// Разрешённые операторы (IT-отдел). Чаты без участия этих операторов отбрасываются,
// остальные операторы в расчёте игнорируются. Пустой список = разрешены все.
const IT_OPERATOR_IDS = new Set(
  (process.env.IT_OPERATOR_IDS || '7612,626,838')
    .split(',').map(s => s.trim()).filter(Boolean)
);

export function isAllowedOperator(id) {
  return IT_OPERATOR_IDS.size === 0 || IT_OPERATOR_IDS.has(String(id));
}

export function formatSeconds(seconds) {
  if (!seconds || seconds === 0) return '0 сек';
  if (seconds < 60) return `${Math.round(seconds)} сек`;
  if (seconds < 3600) {
    const min = Math.floor(seconds / 60);
    const sec = Math.round(seconds % 60);
    return sec > 0 ? `${min} мин ${sec} сек` : `${min} мин`;
  }
  if (seconds < 86400) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return minutes > 0 ? `${hours} ч ${minutes} мин` : `${hours} ч`;
  }
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  return hours > 0 ? `${days} д ${hours} ч` : `${days} д`;
}

function parseBitrixDate(value) {
  if (!value) return null;
  if (typeof value === 'object') return null;
  const date = new Date(value);
  return isNaN(date.getTime()) ? null : date;
}

function timeBetween(from, to, mode = TIME_MODE) {
  if (!from || !to) return 0;
  if (to <= from) return 0;
  if (mode === 'working') return workingSecondsBetween(from, to);
  return Math.round((to - from) / 1000);
}

/**
 * Системное сообщение (бот welcome, vote, и т.д.)
 */
function isSystemMessage(msg) {
  if (!msg.author_id || msg.author_id === 0 || msg.author_id === '0') return true;
  const p = msg.params || {};
  // Голосование/оценка — и в UPPER (im.dialog.messages.get), и в camelCase (session.history.get)
  if (p.IMOL_VOTE || p.imolVote) return true;
  if (p.IMOL_VOTE_HEAD || p.imolVoteHead) return true;
  if (p.IMOL_VOTE_USER !== undefined || p.imolVoteUser !== undefined) return true;
  const comp = p.COMPONENT_ID || p.componentId;
  if (comp === 'bx-imopenlines-message' || comp === 'ImOpenLinesMessage') return true;
  if (comp === 'StartDialogMessage' || comp === 'FinishDialogMessage') return true;
  return false;
}

/**
 * Оценка клиента из vote-сообщений: like | dislike | null.
 * imolVote/IMOL_VOTE = 'like'|'dislike' (иначе там sid). imolVoteUser/IMOL_VOTE_USER: 5=like, 1=dislike.
 */
function extractClientRating(messages) {
  for (const m of messages) {
    const p = m.params || {};
    const v = p.imolVote ?? p.IMOL_VOTE;
    if (v === 'like' || v === 'dislike') return v;
    const u = p.imolVoteUser ?? p.IMOL_VOTE_USER;
    if (u === 5 || u === '5') return 'like';
    if (u === 1 || u === '1') return 'dislike';
  }
  return null;
}

/**
 * Определяет роль пользователя в чате
 * Возвращает: 'client' | 'operator' | 'bot' | 'unknown'
 */
function getUserRole(user) {
  if (!user) return 'unknown';
  if (user.bot === true) return 'bot';
  // Клиент = extranet user
  if (user.extranet === true || user.type === 'extranet') return 'client';
  // Оператор = внутренний сотрудник
  if (user.type === 'user' && !user.bot) return 'operator';
  return 'unknown';
}

/**
 * Анализирует один диалог и возвращает структурированные метрики
 * для каждого оператора отдельно
 *
 * @param {Object} chat - объект чата из im.recent.list
 * @param {Array} messages - сообщения диалога
 * @param {Object} users - карта id → user
 */
export function analyzeChat(chat, messages, users = {}, { mode = TIME_MODE } = {}) {
  if (!messages || messages.length === 0) return null;

  const { thresholds } = getSettings();
  const answerThreshold = thresholds.avgAnswer;
  const firstAnswerThreshold = thresholds.firstAnswer;

  // Сортируем сообщения по дате
  const sorted = [...messages].sort((a, b) => {
    const dateA = parseBitrixDate(a.date)?.getTime() || 0;
    const dateB = parseBitrixDate(b.date)?.getTime() || 0;
    return dateA - dateB;
  });

  // Определяем клиента и операторов через поле users
  let clientUser = null;
  const operatorsInChat = new Map(); // id → объект данных оператора

  for (const userId in users) {
    const user = users[userId];
    const role = getUserRole(user);

    if (role === 'client') {
      // Первый найденный extranet считаем клиентом
      // (в чате ОЛ обычно один клиент)
      if (!clientUser) clientUser = user;
    } else if (role === 'operator' && isAllowedOperator(user.id)) {
      operatorsInChat.set(String(user.id), {
        id: user.id,
        name: user.name || `${user.first_name || ''} ${user.last_name || ''}`.trim() || `Оператор #${user.id}`,
        avatar: user.avatar || null,
        joinedAt: null,           // время первого сообщения = подключение
        firstAnswerTime: null,    // время от подключения до первого ответа
        responseTimes: [],        // все времена ответов (от сообщения клиента)
        messageCount: 0,
        firstMessageRef: null     // дата первого сообщения (для расчёта SLA)
      });
    }
  }

  // Если клиент не найден через users — берём из chat.user (это запасной путь)
  if (!clientUser && chat.user) {
    clientUser = chat.user;
  }

  const clientId = clientUser?.id ? String(clientUser.id) : null;

  // Идём по сообщениям и заполняем метрики
  let lastClientMessageDate = null;
  let lastClientMessageBeforeJoin = null;  // последнее сообщение клиента ДО подключения каждого оператора

  for (const msg of sorted) {
    if (isSystemMessage(msg)) continue;

    const authorId = msg.author_id;
    const msgDate = parseBitrixDate(msg.date);
    if (!msgDate || !authorId) continue;

    const authorIdStr = String(authorId);
    const isClient = clientId && authorIdStr === clientId;
    const isOperator = operatorsInChat.has(authorIdStr);

    // Если автор не клиент и не известный оператор — это бот или
    // другой неопределённый пользователь, скипаем
    if (!isClient && !isOperator) continue;

    if (isClient) {
      lastClientMessageDate = msgDate;
      continue;
    }

    // Это сообщение оператора
    const op = operatorsInChat.get(authorIdStr);
    op.messageCount++;

    if (op.joinedAt === null) {
      // ПЕРВОЕ сообщение этого оператора = его подключение
      op.joinedAt = msgDate;

      // Время первого ответа = от подключения до первого ответа
      // Но первое сообщение и есть первый ответ.
      // Альтернатива: если есть сообщение клиента ПОСЛЕ подключения но
      // ДО следующего сообщения оператора — оно не учтётся как "первый ответ"
      // Поэтому считаем: firstAnswerTime = 0 (он сам подключился и сразу написал)
      // ИЛИ если клиент написал между подключением и его сообщением — учитываем

      // По заданию: "Подсчитывать от его подключения,
      //   а сразу не можем подключить его ответ после сообщения клиента
      //   и время ответа, когда он подключился?"
      //
      // Это значит:
      // - Если оператор подключился И написал сразу — это его подключение,
      //   firstAnswerTime = 0 секунд
      // - Дальнейшие ответы — обычным образом

      op.firstAnswerTime = 0;
      op.firstAnswerFromClientWait = 0;  // дополнительно: сколько ждал клиент до этого оператора
    } else {
      // Не первое сообщение оператора — обычный ответ
      // Время ответа = от последнего сообщения клиента (или от подключения, если клиент молчал)

      let referenceDate = lastClientMessageDate;

      // Если клиент НЕ писал после подключения этого оператора —
      // не считаем это как "ответ" (оператор сам инициировал)
      if (!referenceDate || referenceDate <= op.joinedAt) {
        continue;
      }

      const seconds = timeBetween(referenceDate, msgDate, mode);

      // Защита от мусора: ответ дольше 30 дней рабочего времени — игнор
      if (seconds > 0 && seconds < 30 * 24 * 3600) {
        op.responseTimes.push({
          clientMessageAt: referenceDate,
          operatorAnswerAt: msgDate,
          seconds,
          inSla: seconds <= answerThreshold
        });
      }

      // После ответа сбрасываем "последнее сообщение клиента"
      lastClientMessageDate = null;
    }
  }

  // Если ни один разрешённый (IT) оператор не писал в чате — это не наш чат, отбрасываем
  const anyOperatorMessaged = [...operatorsInChat.values()].some(op => op.messageCount > 0);
  if (IT_OPERATOR_IDS.size > 0 && !anyOperatorMessaged) return null;

  // Теперь считаем агрегированные метрики для каждого оператора
  const operators = [];
  for (const op of operatorsInChat.values()) {
    if (op.messageCount === 0) continue; // оператор был в users, но не писал

    const totalAnswers = op.responseTimes.length;

    // ВАЖНО: учитываем только тех кто РЕАЛЬНО отвечал клиенту
    // Если человек писал в чат, но не отвечал на сообщения клиента —
    // это коллега-наблюдатель, а не оператор поддержки
    if (totalAnswers === 0) continue;
    const withinSla = op.responseTimes.filter(r => r.inSla).length;
    const violations = totalAnswers - withinSla;
    const slaPercent = totalAnswers > 0 ? Math.round((withinSla / totalAnswers) * 100) : 100;

    const avgAnswer = totalAnswers > 0
      ? Math.round(op.responseTimes.reduce((s, r) => s + r.seconds, 0) / totalAnswers)
      : 0;

    const maxAnswer = totalAnswers > 0
      ? Math.max(...op.responseTimes.map(r => r.seconds))
      : 0;

    operators.push({
      id: op.id,
      name: op.name,
      avatar: op.avatar,
      joinedAt: op.joinedAt,
      firstAnswerTime: op.firstAnswerTime,
      firstAnswerFormatted: formatSeconds(op.firstAnswerTime),
      totalMessages: op.messageCount,
      totalAnswers,
      withinSla,
      violations,
      slaPercent,
      avgAnswer,
      avgAnswerFormatted: formatSeconds(avgAnswer),
      maxAnswer,
      maxAnswerFormatted: formatSeconds(maxAnswer)
    });
  }

  // Сортируем операторов по количеству сообщений (главный — наверху)
  operators.sort((a, b) => b.totalMessages - a.totalMessages);

  // Общие метрики чата
  const firstMsgDate = parseBitrixDate(sorted[0].date);
  const lastMsgDate = parseBitrixDate(sorted[sorted.length - 1].date);

  const totalViolations = operators.reduce((s, o) => s + o.violations, 0);
  const totalAnswers = operators.reduce((s, o) => s + o.totalAnswers, 0);
  const totalWithinSla = operators.reduce((s, o) => s + o.withinSla, 0);
  const overallSlaPercent = totalAnswers > 0
    ? Math.round((totalWithinSla / totalAnswers) * 100)
    : 100;

  // Самое раннее подключение оператора — для оценки скорости реакции команды
  const firstOperatorJoined = operators
    .map(o => o.joinedAt)
    .filter(d => d)
    .sort((a, b) => a - b)[0] || null;

  const timeToFirstOperator = firstOperatorJoined && firstMsgDate
    ? timeBetween(firstMsgDate, firstOperatorJoined, mode)
    : 0;

  return {
    chatId: chat.chat_id || chat.chat?.id,
    sessionId: chat.sessionId ?? null,
    title: chat.title || '',
    clientRating: extractClientRating(sorted),
    dateCreate: firstMsgDate,
    dateLastMessage: lastMsgDate,
    messageCount: sorted.length,

    client: clientUser ? {
      id: clientUser.id,
      name: clientUser.name || `${clientUser.first_name || ''} ${clientUser.last_name || ''}`.trim(),
      avatar: clientUser.avatar || null
    } : null,

    operators,

    overallStats: {
      totalOperators: operators.length,
      totalAnswers,
      totalWithinSla,
      totalViolations,
      slaPercent: overallSlaPercent,
      firstOperatorJoined,
      timeToFirstOperator,
      timeToFirstOperatorFormatted: formatSeconds(timeToFirstOperator),
      // Время до первого ответа в рамках порога SLA (только если оператор реально подключился)
      firstAnswerInSla: firstOperatorJoined ? timeToFirstOperator <= firstAnswerThreshold : null
    },

    mode
  };
}

/**
 * Сортирует чаты по иерархии:
 * 1) дата создания (новые сверху)
 * 2) количество сообщений (больше сверху)
 * 3) количество нарушений SLA (больше сверху)
 */
export function sortChats(chats) {
  return [...chats].sort((a, b) => {
    // 1. По дате создания (DESC)
    const dateA = a.dateCreate?.getTime() || 0;
    const dateB = b.dateCreate?.getTime() || 0;
    if (dateA !== dateB) return dateB - dateA;

    // 2. По количеству сообщений (DESC)
    if (a.messageCount !== b.messageCount) {
      return b.messageCount - a.messageCount;
    }

    // 3. По нарушениям SLA (DESC)
    return b.overallStats.totalViolations - a.overallStats.totalViolations;
  });
}

/**
 * Агрегирует данные по операторам через все чаты
 */
export function aggregateOperators(chats) {
  const opMap = new Map();  // id → агрегированные данные

  for (const chat of chats) {
    if (!chat) continue;

    for (const op of chat.operators) {
      const id = String(op.id);

      if (!opMap.has(id)) {
        opMap.set(id, {
          id: op.id,
          name: op.name,
          avatar: op.avatar,
          chatsCount: 0,
          totalAnswers: 0,
          withinSla: 0,
          violations: 0,
          sumAnswerTime: 0,
          maxAnswer: 0
        });
      }

      const agg = opMap.get(id);
      agg.chatsCount += 1;
      agg.totalAnswers += op.totalAnswers;
      agg.withinSla += op.withinSla;
      agg.violations += op.violations;
      agg.sumAnswerTime += op.avgAnswer * op.totalAnswers;
      if (op.maxAnswer > agg.maxAnswer) agg.maxAnswer = op.maxAnswer;
    }
  }

  return Array.from(opMap.values()).map(agg => {
    const avgAnswer = agg.totalAnswers > 0
      ? Math.round(agg.sumAnswerTime / agg.totalAnswers)
      : 0;
    const slaPercent = agg.totalAnswers > 0
      ? Math.round((agg.withinSla / agg.totalAnswers) * 100)
      : 100;

    return {
      id: agg.id,
      name: agg.name,
      avatar: agg.avatar,
      chatsCount: agg.chatsCount,
      totalAnswers: agg.totalAnswers,
      withinSla: agg.withinSla,
      violations: agg.violations,
      slaPercent,
      avgAnswer,
      avgAnswerFormatted: formatSeconds(avgAnswer),
      maxAnswer: agg.maxAnswer,
      maxAnswerFormatted: formatSeconds(agg.maxAnswer)
    };
  }).sort((a, b) => b.totalAnswers - a.totalAnswers);
}

/**
 * Общая сводка по всем чатам
 */
export function calculateSummary(chats) {
  const valid = chats.filter(c => c !== null);
  const { thresholds } = getSettings();

  const totalAnswers = valid.reduce((s, c) => s + c.overallStats.totalAnswers, 0);
  const totalWithinSla = valid.reduce((s, c) => s + c.overallStats.totalWithinSla, 0);
  const totalViolations = valid.reduce((s, c) => s + c.overallStats.totalViolations, 0);
  const slaPercent = totalAnswers > 0
    ? Math.round((totalWithinSla / totalAnswers) * 100)
    : 100;

  // --- Метрика 1: время до первого ответа ---
  const firstAnswerTimes = valid
    .map(c => c.overallStats)
    .filter(s => s.firstOperatorJoined && s.timeToFirstOperator > 0)
    .map(s => s.timeToFirstOperator);
  const avgFirstAnswer = firstAnswerTimes.length
    ? Math.round(firstAnswerTimes.reduce((a, b) => a + b, 0) / firstAnswerTimes.length)
    : 0;
  const firstAnswerWithinSla = firstAnswerTimes.filter(t => t <= thresholds.firstAnswer).length;
  const firstAnswerSlaPercent = firstAnswerTimes.length
    ? Math.round((firstAnswerWithinSla / firstAnswerTimes.length) * 100)
    : 100;

  // --- Метрика 2: среднее время ответа (по всем ответам операторов) ---
  let answerSum = 0, answerCount = 0;
  for (const c of valid) {
    for (const op of c.operators) {
      answerSum += op.avgAnswer * op.totalAnswers;
      answerCount += op.totalAnswers;
    }
  }
  const avgAnswer = answerCount ? Math.round(answerSum / answerCount) : 0;

  // --- Метрика 3: среднее время решения (только закрытые чаты с resolutionTime) ---
  const resolutionTimes = valid
    .map(c => c.resolutionTime)
    .filter(t => typeof t === 'number' && t > 0);
  const avgResolution = resolutionTimes.length
    ? Math.round(resolutionTimes.reduce((a, b) => a + b, 0) / resolutionTimes.length)
    : 0;
  const resolutionWithinSla = resolutionTimes.filter(t => t <= thresholds.resolution).length;
  const resolutionSlaPercent = resolutionTimes.length
    ? Math.round((resolutionWithinSla / resolutionTimes.length) * 100)
    : 100;

  // --- Оценки клиентов (CSI) ---
  let likes = 0, dislikes = 0;
  for (const c of valid) {
    if (c.clientRating === 'like') likes++;
    else if (c.clientRating === 'dislike') dislikes++;
  }
  const ratedCount = likes + dislikes;
  const csiPercent = ratedCount > 0 ? Math.round((likes / ratedCount) * 100) : null;

  // Уникальные операторы
  const uniqueOperators = new Set();
  for (const c of valid) {
    for (const o of c.operators) uniqueOperators.add(o.id);
  }

  return {
    totalChats: valid.length,
    totalAnswers,
    totalWithinSla,
    totalViolations,
    slaPercent,
    uniqueOperators: uniqueOperators.size,

    // Удовлетворённость клиентов (CSI)
    csi: {
      likes,
      dislikes,
      ratedCount,
      csiPercent
    },

    // Три ключевые SLA-метрики
    firstAnswer: {
      avg: avgFirstAnswer,
      avgFormatted: formatSeconds(avgFirstAnswer),
      withinSla: firstAnswerWithinSla,
      count: firstAnswerTimes.length,
      slaPercent: firstAnswerSlaPercent,
      threshold: thresholds.firstAnswer,
      thresholdFormatted: formatSeconds(thresholds.firstAnswer)
    },
    answer: {
      avg: avgAnswer,
      avgFormatted: formatSeconds(avgAnswer),
      count: answerCount,
      slaPercent,
      threshold: thresholds.avgAnswer,
      thresholdFormatted: formatSeconds(thresholds.avgAnswer)
    },
    resolution: {
      avg: avgResolution,
      avgFormatted: formatSeconds(avgResolution),
      withinSla: resolutionWithinSla,
      count: resolutionTimes.length,
      slaPercent: resolutionSlaPercent,
      threshold: thresholds.resolution,
      thresholdFormatted: formatSeconds(thresholds.resolution)
    },

    thresholds,
    // Совместимость со старым фронтом
    slaThreshold: thresholds.avgAnswer,
    slaThresholdFormatted: formatSeconds(thresholds.avgAnswer),
    workTime: getWorkTimeConfig()
  };
}
