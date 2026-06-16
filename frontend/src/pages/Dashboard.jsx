import { useEffect, useState, useCallback } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useToast } from '../hooks/useToast';
import {
  fetchSummary,
  fetchChats,
  fetchOperators,
  fetchDynamics,
  fetchConfig,
  buildParams
} from '../lib/api';
import SummaryCards from '../components/SummaryCards';
import SlaMetricsCards from '../components/SlaMetricsCards';
import OperatorsTable from '../components/OperatorsTable';
import DynamicsChart from '../components/DynamicsChart';
import ViolationsList from '../components/ViolationsList';

export default function Dashboard() {
  const { period, status, operatorId, refreshNonce } = useOutletContext();
  const toast = useToast();

  const [initialLoading, setInitialLoading] = useState(true);
  const [reloading, setReloading] = useState(false);
  const [error, setError] = useState(null);

  const [summary, setSummary] = useState(null);
  const [chats, setChats] = useState([]);
  const [operators, setOperators] = useState([]);
  const [dynamics, setDynamics] = useState([]);
  const [config, setConfig] = useState(null);

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (silent) setReloading(true);
    else setInitialLoading(true);
    setError(null);

    try {
      const params = buildParams(period, status, operatorId);
      const [s, c, o, d] = await Promise.all([
        fetchSummary(params),
        fetchChats({ ...params, pageSize: 100 }),
        fetchOperators(params),
        fetchDynamics({ ...params, group: 'day' })
      ]);

      setSummary(s.summary);
      setChats(c.chats);
      setOperators(o.operators);
      setDynamics(d.dynamics);
    } catch (e) {
      console.error(e);
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      toast.error(`Ошибка загрузки: ${msg}`);
    } finally {
      setInitialLoading(false);
      setReloading(false);
    }
  }, [period, status, operatorId, toast]);

  useEffect(() => {
    fetchConfig().then(setConfig).catch(e => console.warn('Config load failed:', e));
  }, []);

  useEffect(() => {
    const hasData = summary !== null;
    loadData({ silent: hasData });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, status, operatorId, refreshNonce]);

  return (
    <div className="space-y-6 relative">
      {reloading && (
        <div className="fixed inset-0 z-20 pointer-events-none flex items-start justify-center pt-32">
          <div className="bg-white shadow-lg rounded-full px-4 py-2 flex items-center gap-2 border border-slate-200 pointer-events-auto">
            <Loader2 size={16} className="animate-spin text-brand-600" />
            <span className="text-sm text-slate-700">Загружаю данные...</span>
          </div>
        </div>
      )}

      {error && !initialLoading && (
        <div className="card bg-rose-50 border-rose-200 text-rose-700">
          <p className="font-medium">Ошибка загрузки</p>
          <p className="text-sm mt-1">{error}</p>
        </div>
      )}

      <SummaryCards summary={summary} loading={initialLoading} />

      <SlaMetricsCards summary={summary} loading={initialLoading} />

      {config && (
        <div className="text-xs text-slate-500 -mt-2 px-1">
          🎯 Пороги SLA: 1-й ответ {config.thresholds?.firstAnswerFormatted} · ответ{' '}
          {config.thresholds?.avgAnswerFormatted} · решение {config.thresholds?.resolutionFormatted}
          {' '}· ⏰ Учёт: {config.workTime.workDays}{' '}
          {config.workTime.workStartHour}:00–{config.workTime.workEndHour}:00 {config.workTime.timezone}
        </div>
      )}

      <DynamicsChart dynamics={dynamics} loading={initialLoading} />

      <OperatorsTable operators={operators} loading={initialLoading} />

      <ViolationsList chats={chats} loading={initialLoading} limit={10} />
    </div>
  );
}
