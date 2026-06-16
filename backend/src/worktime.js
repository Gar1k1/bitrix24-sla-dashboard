/**
 * УТИЛИТА РАБОЧЕГО ВРЕМЕНИ
 *
 * Жёсткий учёт SLA: время считается только в рамках рабочей недели и рабочих часов.
 * Параметры (часы начала/конца, рабочие дни, таймзона) настраиваются на вкладке
 * "Настройка SLA" и хранятся в БД — берём их из settings.js на момент расчёта.
 * Дефолты: 9:00–18:00 МСК, Пн–Пт.
 */

import { getSettings } from './settings.js';

function cfg() {
  const { workTime } = getSettings();
  return {
    timezone: workTime.timezone,
    startHour: workTime.workStartHour,
    endHour: workTime.workEndHour,
    workDays: workTime.workDays
  };
}

function getMoscowParts(date, timezone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false, weekday: 'short'
  });

  const parts = {};
  for (const p of formatter.formatToParts(date)) parts[p.type] = p.value;

  const weekdays = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  return {
    year: parseInt(parts.year),
    month: parseInt(parts.month),
    day: parseInt(parts.day),
    hour: parseInt(parts.hour === '24' ? '0' : parts.hour),
    minute: parseInt(parts.minute),
    second: parseInt(parts.second),
    weekday: weekdays[parts.weekday]
  };
}

/**
 * Смещение таймзоны (в часах) относительно UTC для заданной даты.
 * Нужно, чтобы корректно строить "локальную" дату начала/конца рабочего дня,
 * не завязываясь жёстко на МСК (+3).
 */
function tzOffsetHours(date, timezone) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, timeZoneName: 'shortOffset'
  });
  const tzName = dtf.formatToParts(date).find(p => p.type === 'timeZoneName')?.value || 'GMT+0';
  const m = tzName.match(/GMT([+-]\d{1,2})(?::(\d{2}))?/);
  if (!m) return 0;
  const h = parseInt(m[1], 10);
  const min = m[2] ? parseInt(m[2], 10) : 0;
  return h + (h < 0 ? -min / 60 : min / 60);
}

function createLocalDate(year, month, day, hour, conf, refDate) {
  // Строим UTC-время, соответствующее локальному hour:00 в нужной таймзоне.
  const offset = tzOffsetHours(refDate, conf.timezone);
  return new Date(Date.UTC(year, month - 1, day, hour - offset, 0, 0));
}

function isWorkday(date, conf) {
  const { weekday } = getMoscowParts(date, conf.timezone);
  return conf.workDays.includes(weekday);
}

function nextWorkdayStart(date, conf) {
  let parts = getMoscowParts(date, conf.timezone);
  let next = createLocalDate(parts.year, parts.month, parts.day + 1, conf.startHour, conf, date);
  while (!isWorkday(next, conf)) {
    parts = getMoscowParts(next, conf.timezone);
    next = createLocalDate(parts.year, parts.month, parts.day + 1, conf.startHour, conf, next);
  }
  return next;
}

function startOfWorkday(date, conf) {
  const { year, month, day } = getMoscowParts(date, conf.timezone);
  return createLocalDate(year, month, day, conf.startHour, conf, date);
}

function endOfWorkday(date, conf) {
  const { year, month, day } = getMoscowParts(date, conf.timezone);
  return createLocalDate(year, month, day, conf.endHour, conf, date);
}

export function snapToWorkTime(date) {
  if (!date) return null;
  const conf = cfg();
  if (!isWorkday(date, conf)) return nextWorkdayStart(date, conf);

  const parts = getMoscowParts(date, conf.timezone);
  if (parts.hour < conf.startHour) return startOfWorkday(date, conf);
  if (parts.hour >= conf.endHour) return nextWorkdayStart(date, conf);

  return date;
}

export function workingSecondsBetween(from, to) {
  if (!from || !to) return 0;
  if (to <= from) return 0;

  const conf = cfg();
  let cursor = snapToWorkTime(from);
  let totalSeconds = 0;
  let iterations = 0;
  const MAX_ITERATIONS = 1000;

  while (cursor < to && iterations < MAX_ITERATIONS) {
    iterations++;
    if (!isWorkday(cursor, conf)) {
      cursor = nextWorkdayStart(cursor, conf);
      continue;
    }

    const dayEnd = endOfWorkday(cursor, conf);
    const segmentEnd = to < dayEnd ? to : dayEnd;

    if (segmentEnd > cursor) totalSeconds += (segmentEnd - cursor) / 1000;
    if (to <= dayEnd) break;

    cursor = nextWorkdayStart(cursor, conf);
  }

  return Math.round(totalSeconds);
}

const DAY_NAMES = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

export function getWorkTimeConfig() {
  const { workTime } = getSettings();
  const days = [...workTime.workDays].sort();
  // Компактная подпись диапазона дней, если они идут подряд
  let workDaysLabel;
  if (days.length && days.every((d, i) => i === 0 || d === days[i - 1] + 1)) {
    workDaysLabel = days.length === 1
      ? DAY_NAMES[days[0]]
      : `${DAY_NAMES[days[0]]}-${DAY_NAMES[days[days.length - 1]]}`;
  } else {
    workDaysLabel = days.map(d => DAY_NAMES[d]).join(', ');
  }

  return {
    timezone: workTime.timezone,
    workStartHour: workTime.workStartHour,
    workEndHour: workTime.workEndHour,
    workDaysList: days,
    workDays: workDaysLabel
  };
}
