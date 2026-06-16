import { User, Headset, ExternalLink } from 'lucide-react';
import { formatDate, formatSeconds, getSlaBadgeClass, getRatingDisplay } from '../lib/format';
import { getBitrixChatUrl } from '../lib/bitrix';

function Person({ person, fallback, icon: Icon }) {
  if (!person) return <span className="text-slate-400">{fallback}</span>;
  return (
    <div className="flex items-center gap-2">
      {person.avatar ? (
        <img src={person.avatar} alt="" className="w-7 h-7 rounded-full object-cover" />
      ) : (
        <div className="w-7 h-7 rounded-full bg-slate-200 flex items-center justify-center">
          <Icon size={13} className="text-slate-500" />
        </div>
      )}
      <span className="text-slate-800">{person.name}</span>
    </div>
  );
}

export default function CommunicationsTable({ rows, loading }) {
  if (loading) {
    return (
      <div className="card">
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Коммуникации</h3>
        <div className="space-y-3">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="h-12 bg-slate-100 rounded animate-pulse"></div>
          ))}
        </div>
      </div>
    );
  }

  if (!rows?.length) {
    return (
      <div className="card">
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Коммуникации</h3>
        <div className="text-center py-8 text-slate-500">Нет данных за выбранный период</div>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <h3 className="text-lg font-semibold text-slate-900 mb-4">Коммуникации ({rows.length})</h3>

      <div className="overflow-x-auto -mx-6">
        <table className="w-full">
          <thead className="border-b border-slate-200">
            <tr className="text-xs font-medium text-slate-500 uppercase whitespace-nowrap">
              <th className="text-left py-2 px-6">Коммуникация</th>
              <th className="text-left py-2 px-3">Ответственный</th>
              <th className="text-left py-2 px-3">Пользователь</th>
              <th className="text-right py-2 px-3">1-й ответ</th>
              <th className="text-right py-2 px-3">Решение</th>
              <th className="text-center py-2 px-3">Оценка</th>
              <th className="text-right py-2 px-6">SLA</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(row => {
              const url = getBitrixChatUrl(row.chatId);
              return (
                <tr key={row.chatId} className="hover:bg-slate-50">
                  <td className="py-3 px-6">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-medium text-slate-900 truncate max-w-xs">{row.communication}</span>
                      {row.isActive
                        ? <span className="badge-success flex-shrink-0">Активен</span>
                        : <span className="badge-neutral flex-shrink-0">Закрыт</span>}
                      {url && (
                        <a href={url} target="_blank" rel="noopener noreferrer"
                          className="text-slate-400 hover:text-brand-600 flex-shrink-0" title="Открыть в Битрикс24">
                          <ExternalLink size={13} />
                        </a>
                      )}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">{formatDate(row.dateCreate)}</div>
                  </td>
                  <td className="py-3 px-3"><Person person={row.responsible} fallback="— не назначен" icon={Headset} /></td>
                  <td className="py-3 px-3"><Person person={row.client} fallback="—" icon={User} /></td>
                  <td className="text-right py-3 px-3 font-mono text-sm text-slate-700 whitespace-nowrap">
                    {row.firstAnswerFormatted || '—'}
                  </td>
                  <td className="text-right py-3 px-3 font-mono text-sm text-slate-700 whitespace-nowrap">
                    {row.resolutionSeconds != null ? formatSeconds(row.resolutionSeconds) : '—'}
                  </td>
                  <td className="text-center py-3 px-3">
                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-xs ${getRatingDisplay(row.clientRating).cls}`}
                      title={getRatingDisplay(row.clientRating).label}>
                      {getRatingDisplay(row.clientRating).icon}
                    </span>
                  </td>
                  <td className="text-right py-3 px-6">
                    <span className={getSlaBadgeClass(row.slaPercent)}>{row.slaPercent}%</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
