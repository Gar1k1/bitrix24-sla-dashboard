import { useState } from 'react';
import { Calendar } from 'lucide-react';

const PRESETS = [
  { value: 'today', label: 'Сегодня' },
  { value: 'week', label: 'Неделя' },
  { value: 'month', label: 'Месяц' },
  { value: '3m', label: '3 месяца' },
  { value: '6m', label: '6 месяцев' },
  { value: 'year', label: 'Год' },
  { value: 'all', label: 'Всё время' }
];

export default function PeriodFilter({ value, onChange }) {
  const [showCustom, setShowCustom] = useState(false);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const isCustom = value?.from || value?.to;

  function selectPreset(preset) {
    setShowCustom(false);
    onChange({ period: preset, from: null, to: null });
  }

  function applyCustom() {
    if (!customFrom) return;
    onChange({ period: null, from: customFrom, to: customTo || null });
    setShowCustom(false);
  }

  return (
    <div className="card">
      <div className="flex flex-wrap items-center gap-2">
        {PRESETS.map(p => (
          <button
            key={p.value}
            onClick={() => selectPreset(p.value)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition ${
              value?.period === p.value && !isCustom
                ? 'bg-brand-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {p.label}
          </button>
        ))}

        <button
          onClick={() => setShowCustom(!showCustom)}
          className={`px-3 py-1.5 rounded-lg text-sm font-medium transition flex items-center gap-1.5 ${
            isCustom
              ? 'bg-brand-600 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <Calendar size={14} />
          Период
        </button>

        {isCustom && (
          <span className="text-sm text-slate-600 ml-2">
            {value.from} {value.to ? `— ${value.to}` : ''}
          </span>
        )}
      </div>

      {showCustom && (
        <div className="mt-3 pt-3 border-t border-slate-200 flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs text-slate-600 mb-1">От</label>
            <input
              type="date"
              className="input text-sm"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs text-slate-600 mb-1">До (необязательно)</label>
            <input
              type="date"
              className="input text-sm"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
            />
          </div>
          <button onClick={applyCustom} className="btn-primary text-sm">
            Применить
          </button>
        </div>
      )}
    </div>
  );
}
