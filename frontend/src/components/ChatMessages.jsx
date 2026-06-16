import { useEffect, useState } from 'react';
import { Loader2, User, Headset } from 'lucide-react';
import { fetchMessages, fetchSessionMessages } from '../lib/api';
import { formatDate } from '../lib/format';

/**
 * Лента переписки чата. Сообщения клиента — слева, операторов — справа,
 * системные/прочие — по центру серым.
 * Для архивных диалогов передаётся sessionId (один chat_id = много сессий).
 */
export default function ChatMessages({ chatId, sessionId }) {
  const [messages, setMessages] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    const loader = sessionId ? fetchSessionMessages(sessionId) : fetchMessages(chatId);
    loader
      .then(data => { if (alive) setMessages(data.messages || []); })
      .catch(e => { if (alive) setError(e.response?.data?.error || e.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [chatId, sessionId]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-500 py-4">
        <Loader2 size={16} className="animate-spin" /> Загружаю переписку...
      </div>
    );
  }

  if (error) {
    return <div className="text-sm text-rose-600 py-3">Не удалось загрузить переписку: {error}</div>;
  }

  if (!messages?.length) {
    return <div className="text-sm text-slate-500 py-3">Переписка пуста или ещё не сохранена в БД.</div>;
  }

  return (
    <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
      {messages.map(msg => {
        const isClient = msg.authorRole === 'client';
        const isOperator = msg.authorRole === 'operator';

        if (!isClient && !isOperator) {
          return (
            <div key={msg.id} className="text-center">
              <span className="inline-block text-xs text-slate-400 bg-slate-100 rounded px-2 py-1">
                {msg.text || '—'}
              </span>
            </div>
          );
        }

        return (
          <div key={msg.id} className={`flex ${isOperator ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[75%] rounded-2xl px-3 py-2 ${
              isOperator ? 'bg-brand-600 text-white' : 'bg-white border border-slate-200 text-slate-800'
            }`}>
              <div className={`flex items-center gap-1.5 mb-0.5 text-xs ${isOperator ? 'text-brand-100' : 'text-slate-500'}`}>
                {isOperator ? <Headset size={11} /> : <User size={11} />}
                <span className="font-medium">{msg.authorName}</span>
                <span className="opacity-70">· {formatDate(msg.date, 'dd.MM HH:mm')}</span>
              </div>
              <div className="text-sm whitespace-pre-wrap break-words">{msg.text || '—'}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
