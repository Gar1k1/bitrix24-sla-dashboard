/**
 * Утилиты форматирования
 */

import { format, parseISO } from 'date-fns';
import { ru } from 'date-fns/locale';

/**
 * Форматирует секунды в человекочитаемый вид
 */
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

/**
 * Форматирует дату в локальный формат
 */
export function formatDate(date, pattern = 'dd.MM.yyyy HH:mm') {
  if (!date) return '—';
  try {
    const d = typeof date === 'string' ? parseISO(date) : new Date(date);
    return format(d, pattern, { locale: ru });
  } catch {
    return '—';
  }
}

export function formatDateShort(date) {
  return formatDate(date, 'dd.MM.yyyy');
}

/**
 * Цвет для % SLA
 */
export function getSlaColor(percent) {
  if (percent >= 90) return 'text-emerald-600';
  if (percent >= 75) return 'text-amber-600';
  return 'text-rose-600';
}

export function getSlaBadgeClass(percent) {
  if (percent >= 90) return 'badge-success';
  if (percent >= 75) return 'badge-warning';
  return 'badge-danger';
}

/**
 * Оценка клиента: 'like' | 'dislike' | null → отображаемые данные
 */
export function getRatingDisplay(rating) {
  if (rating === 'like') return { icon: '👍', label: 'Доволен', cls: 'bg-emerald-100 text-emerald-700' };
  if (rating === 'dislike') return { icon: '👎', label: 'Недоволен', cls: 'bg-rose-100 text-rose-700' };
  return { icon: '—', label: 'Без оценки', cls: 'bg-slate-100 text-slate-400' };
}

/**
 * Просклонять "чат": 1 чат, 2 чата, 5 чатов
 */
export function pluralize(count, words) {
  const cases = [2, 0, 1, 1, 1, 2];
  const idx = (count % 100 > 4 && count % 100 < 20)
    ? 2
    : cases[Math.min(count % 10, 5)];
  return `${count} ${words[idx]}`;
}

export function pluralChats(n) {
  return pluralize(n, ['чат', 'чата', 'чатов']);
}

export function pluralAnswers(n) {
  return pluralize(n, ['ответ', 'ответа', 'ответов']);
}

export function pluralOperators(n) {
  return pluralize(n, ['оператор', 'оператора', 'операторов']);
}

export function pluralViolations(n) {
  return pluralize(n, ['нарушение', 'нарушения', 'нарушений']);
}
