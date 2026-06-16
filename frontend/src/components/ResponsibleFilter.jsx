import { useEffect, useState } from 'react';
import { UserCog } from 'lucide-react';
import { fetchResponsibles } from '../lib/api';

/**
 * Фильтр по ответственному оператору (только для admin).
 * value — выбранный operatorId (строка) или '' (все).
 */
export default function ResponsibleFilter({ value, onChange }) {
  const [operators, setOperators] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetchResponsibles()
      .then(d => { if (alive) setOperators(d.operators || []); })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  return (
    <div className="flex items-center gap-2">
      <span className="text-sm text-slate-500 flex items-center gap-1.5 whitespace-nowrap">
        <UserCog size={16} /> Ответственный:
      </span>
      <select
        className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 max-w-[220px]"
        value={value || ''}
        onChange={e => onChange(e.target.value)}
        disabled={loading}
      >
        <option value="">Все операторы</option>
        {operators.map(op => (
          <option key={op.id} value={op.id}>{op.name}</option>
        ))}
      </select>
      {value && (
        <button
          onClick={() => onChange('')}
          className="text-xs text-brand-600 hover:text-brand-700 whitespace-nowrap"
        >
          Сбросить
        </button>
      )}
    </div>
  );
}
