import { useState, useEffect, createContext, useContext, useCallback } from 'react';
import { CheckCircle2, XCircle, AlertCircle, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

let nextId = 1;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const remove = useCallback((id) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const show = useCallback((message, { type = 'info', duration = 4000 } = {}) => {
    const id = nextId++;
    setToasts(prev => [...prev, { id, message, type }]);
    if (duration > 0) {
      setTimeout(() => remove(id), duration);
    }
    return id;
  }, [remove]);

  const api = {
    show,
    success: (msg, opts) => show(msg, { ...opts, type: 'success' }),
    error: (msg, opts) => show(msg, { ...opts, type: 'error', duration: opts?.duration ?? 6000 }),
    warning: (msg, opts) => show(msg, { ...opts, type: 'warning' }),
    info: (msg, opts) => show(msg, { ...opts, type: 'info' }),
    remove
  };

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ToastContainer toasts={toasts} onRemove={remove} />
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}

function ToastContainer({ toasts, onRemove }) {
  return (
    <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 pointer-events-none max-w-md">
      {toasts.map(t => (
        <ToastItem key={t.id} toast={t} onRemove={onRemove} />
      ))}
    </div>
  );
}

const ICONS = {
  success: <CheckCircle2 size={18} className="text-emerald-600 flex-shrink-0" />,
  error:   <XCircle size={18} className="text-rose-600 flex-shrink-0" />,
  warning: <AlertCircle size={18} className="text-amber-600 flex-shrink-0" />,
  info:    <Info size={18} className="text-brand-600 flex-shrink-0" />
};

const STYLES = {
  success: 'bg-white border-emerald-200',
  error:   'bg-white border-rose-200',
  warning: 'bg-white border-amber-200',
  info:    'bg-white border-brand-200'
};

function ToastItem({ toast, onRemove }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    requestAnimationFrame(() => setVisible(true));
  }, []);

  return (
    <div
      className={`
        pointer-events-auto
        flex items-start gap-3 px-4 py-3
        rounded-lg shadow-lg border
        transition-all duration-200
        ${STYLES[toast.type]}
        ${visible ? 'translate-x-0 opacity-100' : 'translate-x-4 opacity-0'}
      `}
    >
      {ICONS[toast.type]}
      <div className="flex-1 text-sm text-slate-800">{toast.message}</div>
      <button
        onClick={() => onRemove(toast.id)}
        className="text-slate-400 hover:text-slate-700 transition flex-shrink-0"
        aria-label="Закрыть"
      >
        <X size={16} />
      </button>
    </div>
  );
}
