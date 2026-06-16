import { Target, MessageSquare, Users, AlertTriangle } from 'lucide-react';
import { pluralChats, pluralAnswers, pluralOperators, pluralViolations } from '../lib/format';

export default function SummaryCards({ summary, loading }) {
  if (loading || !summary) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1,2,3,4].map(i => (
          <div key={i} className="card animate-pulse">
            <div className="h-4 bg-slate-200 rounded w-1/2 mb-2"></div>
            <div className="h-8 bg-slate-200 rounded w-3/4"></div>
          </div>
        ))}
      </div>
    );
  }

  const slaColor = summary.slaPercent >= 90 ? 'text-emerald-600' : summary.slaPercent >= 75 ? 'text-amber-600' : 'text-rose-600';
  const slaBg = summary.slaPercent >= 90 ? 'bg-emerald-50' : summary.slaPercent >= 75 ? 'bg-amber-50' : 'bg-rose-50';

  const cards = [
    {
      label: 'Всего чатов',
      value: summary.totalChats,
      subtitle: pluralChats(summary.totalChats),
      icon: <MessageSquare size={20} />,
      color: 'text-brand-600',
      bg: 'bg-brand-50'
    },
    {
      label: '% выполнения SLA',
      value: `${summary.slaPercent}%`,
      subtitle: `${summary.totalWithinSla} из ${summary.totalAnswers}`,
      icon: <Target size={20} />,
      color: slaColor,
      bg: slaBg
    },
    {
      label: 'Операторов',
      value: summary.uniqueOperators,
      subtitle: pluralOperators(summary.uniqueOperators),
      icon: <Users size={20} />,
      color: 'text-violet-600',
      bg: 'bg-violet-50'
    },
    {
      label: 'Нарушений SLA',
      value: summary.totalViolations,
      subtitle: pluralViolations(summary.totalViolations),
      icon: <AlertTriangle size={20} />,
      color: summary.totalViolations > 0 ? 'text-rose-600' : 'text-emerald-600',
      bg: summary.totalViolations > 0 ? 'bg-rose-50' : 'bg-emerald-50'
    }
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((card, i) => (
        <div key={i} className="card">
          <div className="flex items-start justify-between mb-3">
            <span className="text-sm font-medium text-slate-600">{card.label}</span>
            <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${card.bg} ${card.color}`}>
              {card.icon}
            </div>
          </div>
          <div className={`text-3xl font-bold ${card.color}`}>{card.value}</div>
          <div className="text-xs text-slate-500 mt-1">{card.subtitle}</div>
        </div>
      ))}
    </div>
  );
}
