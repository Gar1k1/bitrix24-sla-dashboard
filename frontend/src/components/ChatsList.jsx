import { useState } from 'react';
import { ChevronDown, ChevronRight, User, MessageSquare, Clock, AlertTriangle, ExternalLink, MessagesSquare } from 'lucide-react';
import { formatDate, getSlaBadgeClass, getRatingDisplay } from '../lib/format';
import { getBitrixChatUrl } from '../lib/bitrix';
import ChatMessages from './ChatMessages';

function ChatCard({ chat }) {
  const [expanded, setExpanded] = useState(false);
  const [showMessages, setShowMessages] = useState(false);
  const hasViolations = chat.overallStats.totalViolations > 0;
  const bitrixUrl = getBitrixChatUrl(chat.chatId);
  const isClosed = chat._isActive === false;
  // Время первого ответа — свойство чата, относится к оператору, подключившемуся первым
  const firstJoinedTs = chat.overallStats.firstOperatorJoined
    ? new Date(chat.overallStats.firstOperatorJoined).getTime()
    : null;

  return (
    <div className={`border rounded-xl bg-white overflow-hidden ${isClosed ? 'border-slate-200 opacity-90' : 'border-slate-200'}`}>
      {/* Заголовок чата */}
      <div className="flex items-center hover:bg-slate-50 transition">
        <button
          onClick={() => setExpanded(!expanded)}
          className="flex items-start gap-3 p-4 text-left flex-1 min-w-0"
        >
          {expanded
            ? <ChevronDown size={18} className="text-slate-400 mt-1 flex-shrink-0" />
            : <ChevronRight size={18} className="text-slate-400 mt-1 flex-shrink-0" />
          }
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <div className="font-medium text-slate-900 truncate">{chat.title}</div>
              {isClosed
                ? <span className="badge-neutral flex-shrink-0">Закрыт</span>
                : <span className="badge-success flex-shrink-0">Активен</span>
              }
              {chat.clientRating && (
                <span
                  className={`flex-shrink-0 inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium ${getRatingDisplay(chat.clientRating).cls}`}
                  title={`Оценка клиента: ${getRatingDisplay(chat.clientRating).label}`}
                >
                  {getRatingDisplay(chat.clientRating).icon}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-slate-500">
              <span className="flex items-center gap-1">
                <Clock size={12} />
                {formatDate(chat.dateCreate)}
              </span>
              <span className="flex items-center gap-1">
                <MessageSquare size={12} />
                {chat.messageCount} сообщ.
              </span>
              <span className="flex items-center gap-1">
                <User size={12} />
                {chat.operators.length} опер.
              </span>
              {hasViolations && (
                <span className="flex items-center gap-1 text-rose-600">
                  <AlertTriangle size={12} />
                  {chat.overallStats.totalViolations} наруш.
                </span>
              )}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-2 px-4 flex-shrink-0">
          <span className={getSlaBadgeClass(chat.overallStats.slaPercent)}>
            SLA {chat.overallStats.slaPercent}%
          </span>

          {bitrixUrl && (
            <a
              href={bitrixUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-1.5 text-slate-400 hover:text-brand-600 hover:bg-brand-50 rounded transition"
              title="Открыть в Битрикс24"
              onClick={(e) => e.stopPropagation()}
            >
              <ExternalLink size={14} />
            </a>
          )}
        </div>
      </div>

      {/* Расширенный блок с операторами */}
      {expanded && (
        <div className="border-t border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs uppercase font-medium text-slate-500">
              Операторы в чате ({chat.operators.length})
            </p>
            <button
              onClick={() => setShowMessages(v => !v)}
              className="flex items-center gap-1.5 text-xs font-medium text-brand-600 hover:text-brand-700"
            >
              <MessagesSquare size={14} />
              {showMessages ? 'Скрыть переписку' : 'Показать переписку'}
            </button>
          </div>

          {showMessages && (
            <div className="mb-4 bg-slate-100 rounded-lg p-3">
              <ChatMessages chatId={chat.chatId} sessionId={chat.sessionId} />
            </div>
          )}

          <div className="space-y-3">
            {chat.operators.map(op => {
              const isFirstResponder = firstJoinedTs !== null && op.joinedAt
                && new Date(op.joinedAt).getTime() === firstJoinedTs;
              return (
              <div key={op.id} className="bg-white rounded-lg border border-slate-200 p-3">
                <div className="flex items-start justify-between mb-2">
                  <div className="flex items-center gap-2">
                    {op.avatar ? (
                      <img src={op.avatar} alt="" className="w-8 h-8 rounded-full object-cover" />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center">
                        <User size={14} className="text-slate-500" />
                      </div>
                    )}
                    <div>
                      <div className="font-medium text-sm text-slate-900">{op.name}</div>
                      <div className="text-xs text-slate-500">
                        Подключился: {formatDate(op.joinedAt)}
                      </div>
                    </div>
                  </div>
                  <span className={getSlaBadgeClass(op.slaPercent)}>
                    {op.slaPercent}%
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-3 pt-3 border-t border-slate-100">
                  <div>
                    <div className="text-xs text-slate-500">Ответов</div>
                    <div className="text-sm font-medium text-slate-900">{op.totalAnswers}</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Первый ответ</div>
                    {isFirstResponder ? (
                      <div className={`text-sm font-medium font-mono ${chat.overallStats.firstAnswerInSla === false ? 'text-rose-600' : 'text-emerald-600'}`}>
                        {chat.overallStats.timeToFirstOperatorFormatted}
                      </div>
                    ) : (
                      <div className="text-sm font-medium text-slate-400">—</div>
                    )}
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Ср. ответ</div>
                    <div className="text-sm font-medium text-slate-900 font-mono">
                      {op.avgAnswerFormatted}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Макс. ответ</div>
                    <div className="text-sm font-medium text-slate-900 font-mono">
                      {op.maxAnswerFormatted}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Нарушений</div>
                    <div className={`text-sm font-medium ${op.violations > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                      {op.violations}
                    </div>
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ChatsList({ chats, loading }) {
  if (loading) {
    return (
      <div className="card">
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Чаты</h3>
        <div className="space-y-3">
          {[1,2,3].map(i => (
            <div key={i} className="h-20 bg-slate-100 rounded-xl animate-pulse"></div>
          ))}
        </div>
      </div>
    );
  }

  if (!chats?.length) {
    return (
      <div className="card">
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Чаты</h3>
        <div className="text-center py-12 text-slate-500">
          Нет чатов за выбранный период
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-slate-900">
          Чаты ({chats.length})
        </h3>
        <p className="text-xs text-slate-500">
          Сортировка: дата → сообщения → нарушения
        </p>
      </div>

      <div className="space-y-3">
        {chats.map(chat => (
          <ChatCard key={chat.sessionId || chat.chatId} chat={chat} />
        ))}
      </div>
    </div>
  );
}
