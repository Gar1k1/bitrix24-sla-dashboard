import { useEffect, useState } from 'react';
import { Save, Loader2, ShieldAlert, Clock } from 'lucide-react';
import { useToast } from '../hooks/useToast';
import { useAuth } from '../hooks/useAuth';
import { fetchSettings, updateSettings } from '../lib/api';

const DAYS = [
  { value: 1, label: 'Пн' }, { value: 2, label: 'Вт' }, { value: 3, label: 'Ср' },
  { value: 4, label: 'Чт' }, { value: 5, label: 'Пт' }, { value: 6, label: 'Сб' }, { value: 0, label: 'Вс' }
];

const THRESHOLD_FIELDS = [
  { key: 'firstAnswer', label: 'Время до первого ответа', hint: 'От первого сообщения клиента до подключения оператора' },
  { key: 'avgAnswer', label: 'Среднее время ответа', hint: 'Допустимое время ответа на каждое сообщение клиента' },
  { key: 'resolution', label: 'Среднее время решения', hint: 'От создания чата до его закрытия' }
];

export default function Settings() {
  const toast = useToast();
  const { user } = useAuth();
  const canEdit = user?.role === 'admin';

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // Пороги в минутах для удобства ввода
  const [minutes, setMinutes] = useState({ firstAnswer: 15, avgAnswer: 15, resolution: 240 });
  const [workTime, setWorkTime] = useState({ workStartHour: 9, workEndHour: 18, workDays: [1, 2, 3, 4, 5], timezone: 'Europe/Moscow' });

  useEffect(() => {
    fetchSettings()
      .then(s => {
        setMinutes({
          firstAnswer: Math.round(s.thresholds.firstAnswer / 60),
          avgAnswer: Math.round(s.thresholds.avgAnswer / 60),
          resolution: Math.round(s.thresholds.resolution / 60)
        });
        setWorkTime(s.workTime);
      })
      .catch(e => toast.error(`Ошибка загрузки настроек: ${e.response?.data?.error || e.message}`))
      .finally(() => setLoading(false));
  }, [toast]);

  function toggleDay(d) {
    setWorkTime(wt => ({
      ...wt,
      workDays: wt.workDays.includes(d)
        ? wt.workDays.filter(x => x !== d)
        : [...wt.workDays, d]
    }));
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        thresholds: {
          firstAnswer: Math.round(Number(minutes.firstAnswer) * 60),
          avgAnswer: Math.round(Number(minutes.avgAnswer) * 60),
          resolution: Math.round(Number(minutes.resolution) * 60)
        },
        workTime: {
          workStartHour: Number(workTime.workStartHour),
          workEndHour: Number(workTime.workEndHour),
          workDays: workTime.workDays,
          timezone: workTime.timezone
        }
      };
      await updateSettings(payload);
      toast.success('Настройки SLA сохранены');
    } catch (e) {
      toast.error(`Ошибка сохранения: ${e.response?.data?.error || e.message}`);
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="card flex items-center gap-2 text-slate-500">
        <Loader2 size={16} className="animate-spin" /> Загружаю настройки...
      </div>
    );
  }

  if (!canEdit) {
    return (
      <div className="card bg-amber-50 border-amber-200 text-amber-800 flex items-start gap-3">
        <ShieldAlert size={20} className="mt-0.5 flex-shrink-0" />
        <div>
          <p className="font-medium">Недостаточно прав</p>
          <p className="text-sm mt-1">Менять пороги SLA может только администратор.</p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-2xl">
      <div className="card">
        <h3 className="text-lg font-semibold text-slate-900 mb-1">Пороги SLA</h3>
        <p className="text-sm text-slate-500 mb-4">Время указывается в минутах и считается в рамках рабочего времени.</p>

        <div className="space-y-4">
          {THRESHOLD_FIELDS.map(f => (
            <div key={f.key}>
              <label className="block text-sm font-medium text-slate-700">{f.label}</label>
              <p className="text-xs text-slate-400 mb-1">{f.hint}</p>
              <div className="flex items-center gap-2">
                <input
                  type="number" min="1"
                  className="input max-w-[140px]"
                  value={minutes[f.key]}
                  onChange={e => setMinutes(m => ({ ...m, [f.key]: e.target.value }))}
                />
                <span className="text-sm text-slate-500">мин</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3 className="text-lg font-semibold text-slate-900 mb-1 flex items-center gap-2">
          <Clock size={18} /> Рабочее время
        </h3>
        <p className="text-sm text-slate-500 mb-4">SLA считается только в эти часы и дни недели.</p>

        <div className="grid grid-cols-2 gap-4 mb-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Начало (час)</label>
            <input type="number" min="0" max="23" className="input"
              value={workTime.workStartHour}
              onChange={e => setWorkTime(wt => ({ ...wt, workStartHour: e.target.value }))} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Конец (час)</label>
            <input type="number" min="1" max="24" className="input"
              value={workTime.workEndHour}
              onChange={e => setWorkTime(wt => ({ ...wt, workEndHour: e.target.value }))} />
          </div>
        </div>

        <div className="mb-4">
          <label className="block text-sm font-medium text-slate-700 mb-2">Рабочие дни</label>
          <div className="flex flex-wrap gap-2">
            {DAYS.map(d => {
              const active = workTime.workDays.includes(d.value);
              return (
                <button key={d.value} type="button" onClick={() => toggleDay(d.value)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition ${
                    active ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                  }`}>
                  {d.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Таймзона</label>
          <input type="text" className="input max-w-xs"
            value={workTime.timezone}
            onChange={e => setWorkTime(wt => ({ ...wt, timezone: e.target.value }))} />
          <p className="text-xs text-slate-400 mt-1">Например: Europe/Moscow</p>
        </div>
      </div>

      <button type="submit" disabled={saving} className="btn-primary flex items-center gap-2">
        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
        {saving ? 'Сохранение...' : 'Сохранить'}
      </button>
    </form>
  );
}
