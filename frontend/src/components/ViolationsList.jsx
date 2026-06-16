import { AlertTriangle, ExternalLink, User } from 'lucide-react';
import { formatDate, getSlaBadgeClass } from '../lib/format';
import { getBitrixChatUrl } from '../lib/bitrix';

export default function ViolationsList({ chats, loading, limit = 10 }) {
  if (loading) {
    return (
      <div className="card">
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Топ нарушений SLA</h3>
        <div className="space-y-2">
          {[1,2,3].map(i => (
            <div key={i} className="h-14 bg-slate-100 rounded animate-pulse"></div>
          ))}
        </div>
      </div>
    );
  }

  // Собираем чаты с нарушениями и сортируем по количеству
  const violatedChats = (chats || [])
    .filter(c => c.overallStats.totalViolations > 0)
    .sort((a, b) => b.overallStats.totalViolations - a.overallStats.totalViolations)
    .slice(0, limit);

  if (violatedChats.length === 0) {
    return (
      <div className="card">
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Топ нарушений SLA</h3>
        <div className="flex flex-col items-center justify-center py-8 text-emerald-600">
          <div className="w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center mb-3">
            <AlertTriangle size={24} />
          </div>
          <p className="font-medium">Нарушений нет!</p>
          <p className="text-xs text-slate-500 mt-1">Все ответы в рамках SLA</p>
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-slate-900">
          Топ нарушений SLA
        </h3>
        <span className="text-xs text-slate-500">{violatedChats.length} из {chats.filter(c => c.overallStats.totalViolations > 0).length}</span>
      </div>

      <div className="space-y-2">
        {violatedChats.map((chat, idx) => {
          const bitrixUrl = getBitrixChatUrl(chat.chatId);
          const worstOperator = [...chat.operators].sort((a, b) => b.violations - a.violations)[0];

          return (
            <div
              key={chat.chatId}
              className="flex items-center gap-3 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 transition"
            >
              {/* Номер */}
              <div className="w-7 h-7 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center text-xs font-bold flex-shrink-0">
                {idx + 1}
              </div>

              {/* Контент */}
              <div className="flex-1 min-w-0">
                <div className="font-medium text-sm text-slate-900 truncate">{chat.title}</div>
                <div className="flex flex-wrap items-center gap-3 mt-0.5 text-xs text-slate-500">
                  <span>{formatDate(chat.dateCreate, 'dd.MM.yyyy')}</span>
                  {worstOperator && (
                    <span className="flex items-center gap-1">
                      <User size={11} />
                      {worstOperator.name}
                    </span>
                  )}
                  <span className="text-rose-600 font-medium flex items-center gap-1">
                    <AlertTriangle size={11} />
                    {chat.overallStats.totalViolations} наруш.
                  </span>
                </div>
              </div>

              {/* SLA % */}
              <span className={getSlaBadgeClass(chat.overallStats.slaPercent)}>
                {chat.overallStats.slaPercent}%
              </span>

              {/* Ссылка в Битрикс */}
              {bitrixUrl && (
                <a
                  href={bitrixUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-slate-400 hover:text-brand-600 transition flex-shrink-0"
                  title="Открыть в Битрикс24"
                >
                  <ExternalLink size={16} />
                </a>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
