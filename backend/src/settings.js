/**
 * НАСТРОЙКИ SLA
 *
 * Три настраиваемых порога (в секундах рабочего времени):
 *   firstAnswer — время до первого ответа оператора
 *   avgAnswer   — среднее (по сути допустимое) время ответа на сообщение клиента
 *   resolution  — время решения (от создания чата до закрытия)
 *
 * Плюс параметры рабочего времени, в рамках которого эти времена считаются.
 *
 * Хранятся в таблице settings (ключ 'sla'). Если в БД пусто — берём дефолты,
 * начальные пороги — из .env для обратной совместимости.
 */

import { getSetting, setSetting } from './storage.js';

const SETTINGS_KEY = 'sla';

export const DEFAULT_SETTINGS = {
  thresholds: {
    firstAnswer: parseInt(process.env.SLA_THRESHOLD_SECONDS || '900', 10), // 15 мин
    avgAnswer:   parseInt(process.env.SLA_THRESHOLD_SECONDS || '900', 10), // 15 мин
    resolution:  parseInt(process.env.SLA_RESOLUTION_SECONDS || '14400', 10) // 4 рабочих часа
  },
  workTime: {
    timezone:      process.env.SLA_TIMEZONE || 'Europe/Moscow',
    workStartHour: parseInt(process.env.SLA_WORK_START || '9', 10),
    workEndHour:   parseInt(process.env.SLA_WORK_END || '18', 10),
    workDays:      [1, 2, 3, 4, 5] // Пн-Пт
  }
};

// Кэш в памяти, чтобы не дёргать БД на каждый расчёт метрики.
let cache = null;

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * Текущие настройки SLA (мердж дефолтов и того, что сохранено в БД).
 */
export function getSettings() {
  if (cache) return cache;

  const stored = getSetting(SETTINGS_KEY) || {};
  const merged = {
    thresholds: { ...DEFAULT_SETTINGS.thresholds, ...(stored.thresholds || {}) },
    workTime:   { ...DEFAULT_SETTINGS.workTime, ...(stored.workTime || {}) }
  };
  cache = merged;
  return merged;
}

function isInt(v) {
  return typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v);
}

/**
 * Обновляет настройки. Принимает частичный patch вида
 * { thresholds: {...}, workTime: {...} }. Валидирует значения.
 * Возвращает актуальные настройки. Бросает Error при невалидных данных.
 */
export function updateSettings(patch = {}) {
  const current = getSettings();
  const next = {
    thresholds: { ...current.thresholds },
    workTime:   { ...current.workTime }
  };

  if (patch.thresholds) {
    for (const key of ['firstAnswer', 'avgAnswer', 'resolution']) {
      if (patch.thresholds[key] === undefined) continue;
      const v = Number(patch.thresholds[key]);
      if (!isInt(v) || v <= 0) {
        throw new Error(`Порог "${key}" должен быть целым числом секунд > 0`);
      }
      next.thresholds[key] = v;
    }
  }

  if (patch.workTime) {
    const wt = patch.workTime;
    if (wt.workStartHour !== undefined) {
      const v = Number(wt.workStartHour);
      if (!isInt(v) || v < 0 || v > 23) throw new Error('workStartHour должен быть 0–23');
      next.workTime.workStartHour = v;
    }
    if (wt.workEndHour !== undefined) {
      const v = Number(wt.workEndHour);
      if (!isInt(v) || v < 1 || v > 24) throw new Error('workEndHour должен быть 1–24');
      next.workTime.workEndHour = v;
    }
    if (wt.workDays !== undefined) {
      if (!Array.isArray(wt.workDays) || wt.workDays.some(d => !isInt(d) || d < 0 || d > 6)) {
        throw new Error('workDays должен быть массивом чисел 0–6 (0=Вс)');
      }
      next.workTime.workDays = [...new Set(wt.workDays)].sort();
    }
    if (wt.timezone !== undefined) {
      if (typeof wt.timezone !== 'string' || !wt.timezone.trim()) {
        throw new Error('timezone должен быть непустой строкой');
      }
      next.workTime.timezone = wt.timezone.trim();
    }
  }

  if (next.workTime.workEndHour <= next.workTime.workStartHour) {
    throw new Error('Конец рабочего дня должен быть позже начала');
  }
  if (!next.workTime.workDays.length) {
    throw new Error('Нужен хотя бы один рабочий день');
  }

  setSetting(SETTINGS_KEY, next);
  cache = next;
  return clone(next);
}

/** Сбрасывает кэш (на случай внешнего изменения БД). */
export function invalidateSettingsCache() {
  cache = null;
}
