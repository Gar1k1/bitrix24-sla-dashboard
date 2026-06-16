import { Activity, CheckCircle2 } from 'lucide-react';

/**
 * Фильтр статусов чатов: активные / закрытые
 */
export default function StatusFilter({ value, onChange, rightSlot = null }) {
  const { includeActive = true, includeClosed = false } = value || {};

  function toggle(key) {
    const next = {
      includeActive,
      includeClosed,
      [key]: !value?.[key]
    };

    // Защита: хотя бы один фильтр должен быть включён
    if (!next.includeActive && !next.includeClosed) {
      next.includeActive = true;
    }

    onChange(next);
  }

  return (
    <div className="card">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium text-slate-700">Статус чатов:</span>

        <label className={`
          flex items-center gap-2 px-3 py-1.5 rounded-lg cursor-pointer transition
          ${includeActive ? 'bg-brand-50 text-brand-700 border border-brand-200' : 'bg-slate-50 text-slate-500 border border-slate-200 hover:bg-slate-100'}
        `}>
          <input
            type="checkbox"
            checked={includeActive}
            onChange={() => toggle('includeActive')}
            className="hidden"
          />
          {includeActive
            ? <CheckCircle2 size={14} />
            : <Activity size={14} />
          }
          <span className="text-sm font-medium">Активные</span>
        </label>

        <label className={`
          flex items-center gap-2 px-3 py-1.5 rounded-lg cursor-pointer transition
          ${includeClosed ? 'bg-violet-50 text-violet-700 border border-violet-200' : 'bg-slate-50 text-slate-500 border border-slate-200 hover:bg-slate-100'}
        `}>
          <input
            type="checkbox"
            checked={includeClosed}
            onChange={() => toggle('includeClosed')}
            className="hidden"
          />
          {includeClosed
            ? <CheckCircle2 size={14} />
            : <Activity size={14} />
          }
          <span className="text-sm font-medium">Закрытые</span>
        </label>

        {rightSlot && <div className="ml-auto">{rightSlot}</div>}

        <span className={`text-xs text-slate-400 ${rightSlot ? '' : 'ml-auto'}`}>
          {includeActive && includeClosed && 'Все чаты'}
          {includeActive && !includeClosed && 'Только активные'}
          {!includeActive && includeClosed && 'Только закрытые'}
        </span>
      </div>
    </div>
  );
}
