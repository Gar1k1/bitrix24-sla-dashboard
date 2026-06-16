import { Timer, MessageCircle, CheckCircle2, ThumbsUp } from 'lucide-react';

function MetricCard({ icon: Icon, label, metric }) {
  if (!metric) return null;
  const pct = metric.slaPercent;
  const color = pct >= 90 ? 'text-emerald-600' : pct >= 75 ? 'text-amber-600' : 'text-rose-600';
  const bg = pct >= 90 ? 'bg-emerald-50' : pct >= 75 ? 'bg-amber-50' : 'bg-rose-50';

  return (
    <div className="card">
      <div className="flex items-start justify-between mb-3">
        <span className="text-sm font-medium text-slate-600">{label}</span>
        <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${bg} ${color}`}>
          <Icon size={20} />
        </div>
      </div>
      <div className="flex items-baseline gap-2">
        <div className="text-2xl font-bold text-slate-900 font-mono">{metric.avgFormatted}</div>
        <div className={`text-sm font-semibold ${color}`}>{pct}%</div>
      </div>
      <div className="text-xs text-slate-500 mt-1">
        среднее · порог {metric.thresholdFormatted}
        {typeof metric.count === 'number' && ` · ${metric.count} изм.`}
      </div>
    </div>
  );
}

function CsiCard({ csi }) {
  if (!csi) return null;
  const pct = csi.csiPercent;
  const has = csi.ratedCount > 0;
  const color = !has ? 'text-slate-400' : pct >= 90 ? 'text-emerald-600' : pct >= 75 ? 'text-amber-600' : 'text-rose-600';
  const bg = !has ? 'bg-slate-100' : pct >= 90 ? 'bg-emerald-50' : pct >= 75 ? 'bg-amber-50' : 'bg-rose-50';
  return (
    <div className="card">
      <div className="flex items-start justify-between mb-3">
        <span className="text-sm font-medium text-slate-600">Оценка клиентов (CSI)</span>
        <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${bg} ${color}`}>
          <ThumbsUp size={20} />
        </div>
      </div>
      <div className={`text-2xl font-bold ${color}`}>{has ? `${pct}%` : '—'}</div>
      <div className="text-xs text-slate-500 mt-1">
        👍 {csi.likes} · 👎 {csi.dislikes} · оценили {csi.ratedCount}
      </div>
    </div>
  );
}

export default function SlaMetricsCards({ summary, loading }) {
  if (loading || !summary) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="card animate-pulse">
            <div className="h-4 bg-slate-200 rounded w-1/2 mb-3"></div>
            <div className="h-8 bg-slate-200 rounded w-2/3"></div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <MetricCard icon={Timer} label="Время до первого ответа" metric={summary.firstAnswer} />
      <MetricCard icon={MessageCircle} label="Среднее время ответа" metric={summary.answer} />
      <MetricCard icon={CheckCircle2} label="Среднее время решения" metric={summary.resolution} />
      <CsiCard csi={summary.csi} />
    </div>
  );
}
