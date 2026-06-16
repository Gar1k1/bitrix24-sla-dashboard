/**
 * Кэш данных в памяти с TTL
 *
 * Битрикс API ограничен по запросам (2 req/sec на webhook),
 * а загрузка 8 чатов с сообщениями = 16+ запросов.
 * Поэтому кэшируем результаты.
 */

const cache = new Map();
const DEFAULT_TTL = 5 * 60 * 1000; // 5 минут

export function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

export function setCached(key, data, ttlMs = DEFAULT_TTL) {
  cache.set(key, {
    data,
    expiresAt: Date.now() + ttlMs
  });
}

export function clearCache() {
  cache.clear();
}

export function getCacheStats() {
  return {
    size: cache.size,
    keys: [...cache.keys()]
  };
}

// Запросы, выполняющиеся прямо сейчас (single-flight) — чтобы N одновременных
// обращений с одним ключом не запускали N одинаковых загрузок из Битрикса.
const inflight = new Map();

/**
 * Получает данные из кэша или вычисляет через функцию.
 * Дедуплицирует параллельные обращения: пока идёт загрузка по ключу,
 * остальные ждут тот же промис, а не запускают свою.
 *
 * @param {string} key — ключ кэша
 * @param {Function} fetcher — асинхронная функция получения данных
 * @param {number} ttlMs — время жизни кэша (по умолчанию 5 мин)
 */
export async function cached(key, fetcher, ttlMs = DEFAULT_TTL) {
  const hit = getCached(key);
  if (hit !== null) return hit;

  if (inflight.has(key)) return inflight.get(key);

  const promise = (async () => {
    try {
      const data = await fetcher();
      setCached(key, data, ttlMs);
      return data;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, promise);
  return promise;
}
