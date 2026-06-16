import axios from 'axios';

/**
 * API клиент с автоматической передачей JWT токена
 */
const api = axios.create({
  baseURL: '/api',
  timeout: 60000  // 60 сек на запросы (первая загрузка чатов из Битрикса)
});

// Interceptor: добавляем токен в каждый запрос
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Interceptor: при 401 - очищаем токен и редиректим на логин
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      // Редирект через location т.к. вне React-контекста
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

// ============ AUTH ============

export async function login(username, password) {
  const { data } = await api.post('/auth/login', { login: username, password });
  return data;
}

export async function getMe() {
  const { data } = await api.get('/auth/me');
  return data;
}

// ============ SLA ============

/**
 * Собирает query-параметры из фильтров периода и статуса (общие для страниц).
 */
export function buildParams(period = {}, status = {}, operatorId = null) {
  const params = {
    includeActive: status.includeActive ? '1' : '0',
    includeClosed: status.includeClosed ? '1' : '0'
  };
  if (period.from) params.from = period.from;
  if (period.to) params.to = period.to;
  if (period.period && !period.from) params.period = period.period;
  if (operatorId) params.operatorId = operatorId;
  return params;
}

export async function fetchResponsibles() {
  const { data } = await api.get('/sla/responsibles');
  return data;
}

export async function fetchSummary(params = {}) {
  const { data } = await api.get('/sla/summary', { params });
  return data;
}

export async function fetchChats(params = {}) {
  const { data } = await api.get('/sla/chats', { params });
  return data;
}

export async function fetchChat(chatId) {
  const { data } = await api.get(`/sla/chats/${chatId}`);
  return data;
}

export async function fetchMessages(chatId) {
  const { data } = await api.get(`/sla/chats/${chatId}/messages`);
  return data;
}

export async function fetchSessionMessages(sessionId) {
  const { data } = await api.get(`/sla/sessions/${sessionId}/messages`);
  return data;
}

export async function fetchCommunications(params = {}) {
  const { data } = await api.get('/sla/communications', { params });
  return data;
}

export async function fetchOperators(params = {}) {
  const { data } = await api.get('/sla/operators', { params });
  return data;
}

export async function fetchDynamics(params = {}) {
  const { data } = await api.get('/sla/dynamics', { params });
  return data;
}

export async function fetchViolations(params = {}) {
  const { data } = await api.get('/sla/violations', { params });
  return data;
}

export async function fetchConfig() {
  const { data } = await api.get('/sla/config');
  return data;
}

export async function fetchSettings() {
  const { data } = await api.get('/sla/settings');
  return data;
}

export async function updateSettings(payload) {
  const { data } = await api.put('/sla/settings', payload);
  return data;
}

export async function refreshData() {
  const { data } = await api.post('/sla/refresh');
  return data;
}

export default api;
