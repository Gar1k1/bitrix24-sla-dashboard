import { User } from 'lucide-react';
import { getSlaBadgeClass, pluralChats, pluralAnswers } from '../lib/format';

export default function OperatorsTable({ operators, loading }) {
  if (loading) {
    return (
      <div className="card">
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Сводка по операторам</h3>
        <div className="space-y-3">
          {[1,2,3].map(i => (
            <div key={i} className="h-12 bg-slate-100 rounded animate-pulse"></div>
          ))}
        </div>
      </div>
    );
  }

  if (!operators?.length) {
    return (
      <div className="card">
        <h3 className="text-lg font-semibold text-slate-900 mb-4">Сводка по операторам</h3>
        <div className="text-center py-8 text-slate-500">
          Нет данных за выбранный период
        </div>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <h3 className="text-lg font-semibold text-slate-900 mb-4">
        Сводка по операторам ({operators.length})
      </h3>

      <div className="overflow-x-auto -mx-6">
        <table className="w-full">
          <thead className="border-b border-slate-200">
            <tr className="text-xs font-medium text-slate-500 uppercase whitespace-nowrap">
              <th className="text-left py-2 px-6">Оператор</th>
              <th className="text-right py-2 px-3">Чатов</th>
              <th className="text-right py-2 px-3">Ответов</th>
              <th className="text-right py-2 px-3">Ср. ответ</th>
              <th className="text-right py-2 px-3">Макс. ответ</th>
              <th className="text-right py-2 px-3">Нарушений</th>
              <th className="text-right py-2 px-6">SLA</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {operators.map(op => (
              <tr key={op.id} className="hover:bg-slate-50">
                <td className="py-3 px-6">
                  <div className="flex items-center gap-3">
                    {op.avatar ? (
                      <img src={op.avatar} alt="" className="w-8 h-8 rounded-full object-cover" />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center">
                        <User size={16} className="text-slate-500" />
                      </div>
                    )}
                    <span className="font-medium text-slate-900">{op.name}</span>
                  </div>
                </td>
                <td className="text-right py-3 px-3 text-slate-700">{op.chatsCount}</td>
                <td className="text-right py-3 px-3 text-slate-700">{op.totalAnswers}</td>
                <td className="text-right py-3 px-3 text-slate-700 font-mono text-sm whitespace-nowrap">{op.avgAnswerFormatted}</td>
                <td className="text-right py-3 px-3 text-slate-500 font-mono text-sm whitespace-nowrap">{op.maxAnswerFormatted}</td>
                <td className="text-right py-3 px-3">
                  {op.violations > 0 ? (
                    <span className="text-rose-600 font-medium">{op.violations}</span>
                  ) : (
                    <span className="text-emerald-600">0</span>
                  )}
                </td>
                <td className="text-right py-3 px-6">
                  <span className={getSlaBadgeClass(op.slaPercent)}>
                    {op.slaPercent}%
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
