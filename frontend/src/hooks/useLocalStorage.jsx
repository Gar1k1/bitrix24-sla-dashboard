import { useState, useEffect } from 'react';

/**
 * Хук для синхронизации состояния с localStorage
 *
 * Использование:
 *   const [value, setValue] = useLocalStorage('key', defaultValue);
 */
export function useLocalStorage(key, defaultValue) {
  const [value, setValue] = useState(() => {
    try {
      const item = localStorage.getItem(key);
      return item ? JSON.parse(item) : defaultValue;
    } catch {
      return defaultValue;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      console.warn(`useLocalStorage: failed to save "${key}"`, e);
    }
  }, [key, value]);

  return [value, setValue];
}
