'use client';

import type { FinanceHistoryRecord, FinancePaymentHistory } from '@/lib/financePaymentHistory';

/**
 * Payment history boxes + table for one finance (from buildFinancePaymentHistory).
 * Shared by the Collections "Payment History" pop-up and the Customer Payment History report.
 */

function formatAmount(v: unknown): string {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(v: unknown): string {
  if (!v) return '-';
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString();
}

export default function FinancePaymentHistoryView<T extends FinanceHistoryRecord>({ history }: { history: FinancePaymentHistory<T> }) {
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        <div className="rounded-lg border border-cyan-100 bg-cyan-50/40 px-3 py-2">
          <p className="text-[11px] font-semibold text-slate-500">{history.isDraft ? 'Opening draft value' : 'Contract total (opening)'}</p>
          <p className="text-sm font-bold text-slate-900">{formatAmount(history.opening)}</p>
        </div>
        <div className="rounded-lg border border-emerald-100 bg-emerald-50/40 px-3 py-2">
          <p className="text-[11px] font-semibold text-slate-500">Total paid</p>
          <p className="text-sm font-bold text-emerald-700">{formatAmount(history.totalPaid)}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <p className="text-[11px] font-semibold text-slate-500">{history.isDraft ? 'Draft balance now' : 'Loan balance now'}</p>
          <p className="text-sm font-bold text-slate-900">{formatAmount(history.currentBalance)}</p>
        </div>
        <div className="rounded-lg border border-rose-100 bg-rose-50/40 px-3 py-2">
          <p className="text-[11px] font-semibold text-slate-500">Arrears now</p>
          <p className={`text-sm font-bold ${history.currentArrears > 0.009 ? 'text-rose-700' : 'text-slate-900'}`}>{formatAmount(history.currentArrears)}</p>
        </div>
      </div>

      {history.lines.length === 0 ? (
        <div className="rounded-lg border border-cyan-100 bg-cyan-50/35 p-6 text-center text-sm text-slate-600">No payments recorded for this loan yet.</div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-cyan-100">
          <table className="min-w-full text-sm text-left text-slate-700 bg-white">
            <thead className="bg-cyan-50/70 text-slate-700">
              <tr>
                <th className="px-3 py-2 font-semibold">#</th>
                <th className="px-3 py-2 font-semibold">Date</th>
                <th className="px-3 py-2 font-semibold">Details</th>
                <th className="px-3 py-2 font-semibold text-right">Paid Amount</th>
                <th className="px-3 py-2 font-semibold text-right" title="Installment or interest that fell due and was not paid">
                  Arrears Amount
                </th>
                <th className="px-3 py-2 font-semibold text-right" title="Total arrears still unpaid after this line">
                  Arrears Balance
                </th>
                <th className="px-3 py-2 font-semibold text-right">{history.isDraft ? 'Draft Balance' : 'Loan Balance'}</th>
              </tr>
            </thead>
            <tbody>
              {history.lines.map((line, index) => {
                const isPayment = line.kind === 'payment';
                const rowTone =
                  (line.kind === 'due' && line.arrearsAdded !== null) || line.kind === 'contract_end'
                    ? 'bg-rose-50/60'
                    : line.kind === 'draft_arrears'
                      ? 'bg-amber-50/70'
                      : '';
                return (
                  <tr key={line.key} className={`border-b border-cyan-100 last:border-b-0 ${rowTone}`}>
                    <td className="px-3 py-2 text-slate-500">{index + 1}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{formatDate(line.date)}</td>
                    <td className="px-3 py-2 text-xs">
                      {isPayment && <span className="font-semibold text-emerald-800">Payment received</span>}
                      {line.kind === 'draft_arrears' && <span className="font-semibold text-amber-800">Interest not paid – added as arrears</span>}
                      {line.kind === 'due' &&
                        (line.arrearsAdded !== null ? (
                          <span className="font-semibold text-rose-800">Installment due – not paid</span>
                        ) : (
                          <span className="font-semibold text-slate-600">Installment due – covered by earlier payment</span>
                        ))}
                      {line.kind === 'contract_end' && <span className="font-semibold text-rose-800">Contract ended – whole balance is due</span>}
                      {line.lateDays !== null && line.lateDays > 0 && (
                        <span className="block text-[11px] text-slate-500">
                          {line.lateDays} day{line.lateDays === 1 ? '' : 's'} late
                        </span>
                      )}
                      {line.refund > 0.009 && <span className="block text-[11px] text-slate-500">Refunded {formatAmount(line.refund)}</span>}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {line.paid !== null ? <span className="font-semibold text-emerald-700">{formatAmount(line.paid)}</span> : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {line.arrearsAdded !== null ? (
                        <span className={`font-semibold ${line.kind === 'draft_arrears' ? 'text-amber-800' : 'text-rose-700'}`}>+{formatAmount(line.arrearsAdded)}</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className={`px-3 py-2 text-right whitespace-nowrap ${line.arrearsBalance > 0.009 ? 'font-semibold text-rose-700' : 'text-slate-500'}`}>
                      {formatAmount(line.arrearsBalance)}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-slate-900 whitespace-nowrap">{formatAmount(line.balance)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
