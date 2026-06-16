import { useState } from 'react';
import { Outlet, NavLink, useLocation } from 'react-router-dom';
import { RefreshCw, LogOut, LayoutDashboard, MessagesSquare, Table2, Settings } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { refreshData } from '../lib/api';
import PeriodFilter from './PeriodFilter';
import StatusFilter from './StatusFilter';
import ResponsibleFilter from './ResponsibleFilter';

const DEFAULT_PERIOD = { period: 'month', from: null, to: null };
const DEFAULT_STATUS = { includeActive: true, includeClosed: false };

const TABS = [
  { to: '/', label: 'Дашборд', icon: LayoutDashboard, end: true },
  { to: '/chats', label: 'Чаты и переписка', icon: MessagesSquare },
  { to: '/communications', label: 'Коммуникации', icon: Table2 },
  { to: '/settings', label: 'Настройка SLA', icon: Settings, adminOnly: true }
];

export default function Layout() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const location = useLocation();

  const [period, setPeriod] = useLocalStorage('sla-period', DEFAULT_PERIOD);
  const [status, setStatus] = useLocalStorage('sla-status', DEFAULT_STATUS);
  const [operatorId, setOperatorId] = useLocalStorage('sla-operator', '');
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const isAdmin = user?.role === 'admin';
  // Фильтры периода/статуса не нужны на странице настроек
  const showFilters = location.pathname !== '/settings';
  // Фильтр ответственного — только для admin и только на «Чаты» и «Коммуникации»
  const showResponsible = isAdmin && (location.pathname === '/chats' || location.pathname === '/communications');

  async function handleRefresh() {
    setRefreshing(true);
    const toastId = toast.info('Обновляю данные из Битрикс24...', { duration: 0 });
    try {
      const result = await refreshData();
      toast.remove(toastId);
      toast.success(`Данные обновлены: загружено ${result.chatsLoaded} чатов`);
      setRefreshNonce(n => n + 1);
    } catch (e) {
      toast.remove(toastId);
      const msg = e.response?.data?.error || e.message;
      toast.error(`Ошибка обновления: ${msg}`);
    } finally {
      setRefreshing(false);
    }
  }

  function handleLogout() {
    toast.info('Выход выполнен');
    logout();
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="Логотип"
              className="w-10 h-10 rounded-lg object-cover bg-brand-600"
              onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
            />
            <div>
              <h1 className="text-lg font-bold text-slate-900">SLA Dashboard</h1>
              <p className="text-xs text-slate-500">
                Мир Магнитов · Техническая поддержка IT
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={handleRefresh}
              disabled={refreshing}
              className="btn-secondary text-sm flex items-center gap-2"
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
              {refreshing ? 'Обновление...' : 'Обновить'}
            </button>

            <div className="hidden sm:flex items-center gap-2 text-sm">
              <span className="text-slate-500">Привет,</span>
              <span className="font-medium text-slate-900">{user?.login}</span>
              {isAdmin && <span className="badge-neutral">admin</span>}
            </div>

            <button
              onClick={handleLogout}
              className="text-slate-500 hover:text-slate-900 transition"
              title="Выйти"
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>

        {/* Таб-навигация */}
        <nav className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex gap-1 overflow-x-auto">
          {TABS.filter(t => !t.adminOnly || isAdmin).map(tab => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  `flex items-center gap-2 px-3 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition ${
                    isActive
                      ? 'border-brand-600 text-brand-600'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`
                }
              >
                <Icon size={16} />
                {tab.label}
              </NavLink>
            );
          })}
        </nav>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {showFilters && (
          <>
            <PeriodFilter value={period} onChange={setPeriod} />
            <StatusFilter
              value={status}
              onChange={setStatus}
              rightSlot={showResponsible
                ? <ResponsibleFilter value={operatorId} onChange={setOperatorId} />
                : null}
            />
          </>
        )}

        <Outlet context={{ period, status, operatorId: showResponsible ? operatorId : '', refreshNonce }} />

        <div className="text-center text-xs text-slate-400 py-4">
          SLA Dashboard v2.0 · {new Date().getFullYear()}
        </div>
      </main>
    </div>
  );
}
