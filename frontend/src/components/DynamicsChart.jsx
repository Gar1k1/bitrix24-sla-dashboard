import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { formatDateShort } from '../lib/format';

export default function DynamicsChart({ dynamics, loading }) {
  if (loading) {
    return (
      <div className="card">
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Динамика SLA</h3>
        <div className="h-72 bg-slate-100 rounded animate-pulse"></div>
      </div>
    );
  }

  if (!dynamics?.length) {
    return (
      <div className="card">
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Динамика SLA</h3>
        <div className="text-center py-12 text-slate-500">
          Недостаточно данных для графика
        </div>
      </div>
    );
  }

  const data = dynamics.map(d => ({
    date: d.date,
    dateLabel: formatDateShort(d.date),
    slaPercent: d.slaPercent,
    chats: d.totalChats,
    violations: d.violations
  }));

  return (
    <div className="card">
      <h3 className="text-lg font-semibold text-slate-900 mb-4">Динамика SLA по дням</h3>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Линия SLA */}
        <div>
          <p className="text-sm font-medium text-slate-600 mb-2">% выполнения SLA</p>
          <ResponsiveContainer width="100%" height={250}>
            <LineChart data={data} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="dateLabel" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} domain={[0, 100]} />
              <Tooltip
                contentStyle={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 12 }}
                formatter={(value) => `${value}%`}
              />
              <Line
                type="monotone"
                dataKey="slaPercent"
                stroke="#10b981"
                strokeWidth={2}
                dot={{ fill: '#10b981', r: 4 }}
                activeDot={{ r: 6 }}
                name="SLA %"
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Бары чатов и нарушений */}
        <div>
          <p className="text-sm font-medium text-slate-600 mb-2">Чаты и нарушения</p>
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={data} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="dateLabel" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
              <Tooltip contentStyle={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="chats" fill="#3b82f6" name="Чатов" />
              <Bar dataKey="violations" fill="#ef4444" name="Нарушений" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
