'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, RefreshCw, Search, ShieldAlert, Wrench } from 'lucide-react';

type ArrearsModule = 'microfinance' | 'finance' | 'speed_draft' | 'mortgage';

type CheckRow = {
  id: number;
  code: string;
  customer: string;
  branch: string | null;
  status: string;
  stored: number;
  expected: number | null;
  difference: number | null;
  stored_due_date: string | null;
  expected_due_date: string | null;
  problem: string | null;
  can_fix: boolean;
  fix_note: string | null;
  explanation: string[];
  warnings: string[];
};

type CheckResult = {
  module: ArrearsModule;
  as_of: string;
  rows: CheckRow[];
  summary: {
    loans_checked: number;
    loans_with_problem: number;
    can_fix: number;
    stored_total: number;
    expected_total: number;
    difference_total: number;
  };
};

type FixResult = {
  backup: string | null;
  results: Array<{ id: number; code: string; result: 'fixed' | 'partly_fixed' | 'skipped' | 'failed'; message: string; before?: number; after?: number }>;
};

const MODULES: { key: ArrearsModule; label: string; note: string }[] = [
  { key: 'microfinance', label: 'Microfinance', note: 'Installments due (date + grace passed, or paid on/after the date) x installment − everything collected. Never more than refundable − collected. Negative = paid ahead.' },
  { key: 'finance', label: 'Finance leasing', note: 'Contract installments past due date + grace − everything paid, between 0 and the balance. After the contract end the whole balance is arrears.' },
  { key: 'speed_draft', label: 'Speed Draft', note: 'Monthly interest not paid after due date + grace that the night job has not added yet.' },
  { key: 'mortgage', label: 'Mortgage', note: 'Contract installments past due date + grace − everything paid (same as the Payment History pop-up). Preview only: the mortgage screens use another rule.' },
];

function money(value: number | null | undefined): string {
  if (value === null || value === undefined) return '-';
  return Number(value).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function ArrearsCheckerPanel({ token }: { token: string }) {
  const [module, setModule] = useState<ArrearsModule>('microfinance');
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [selected, setSelected] = useState<Record<number, boolean>>({});
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [fixResult, setFixResult] = useState<FixResult | null>(null);

  const runCheck = async (target: ArrearsModule = module, all: boolean = showAll) => {
    if (!token) return;
    setLoading(true);
    setError(null);
    setSelected({});
    setConfirming(false);
    try {
      const response = await axios.get('/api/arrears-checker', {
        headers: { Authorization: `Bearer ${token}` },
        params: { module: target, show_all: all ? 1 : 0 },
      });
      setResult(response.data?.data ?? null);
    } catch (err: any) {
      setResult(null);
      setError(err?.response?.data?.message || 'Could not check arrears.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setFixResult(null);
    runCheck(module, showAll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module, showAll, token]);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = result?.rows ?? [];
    if (!term) return list;
    return list.filter((row) =>
      [row.code, row.customer, row.branch || '', row.problem || ''].some((value) => value.toLowerCase().includes(term))
    );
  }, [result, search]);

  const fixableRows = rows.filter((row) => row.can_fix && row.problem);
  const selectedRows = (result?.rows ?? []).filter((row) => selected[row.id]);
  const selectedDifference = selectedRows.reduce((sum, row) => sum + (row.difference ?? 0), 0);
  const allFixableSelected = fixableRows.length > 0 && fixableRows.every((row) => selected[row.id]);

  const toggleAll = () => {
    const next: Record<number, boolean> = { ...selected };
    fixableRows.forEach((row) => {
      next[row.id] = !allFixableSelected;
    });
    setSelected(next);
  };

  const runFix = async () => {
    if (!result || selectedRows.length === 0) return;
    setFixing(true);
    setError(null);
    try {
      const response = await axios.post(
        '/api/arrears-checker/recover',
        {
          module: result.module,
          as_of: result.as_of,
          reason: reason.trim(),
          items: selectedRows.map((row) => ({ id: row.id, stored: row.stored })),
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setFixResult(response.data?.data ?? null);
      setReason('');
      await runCheck();
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Fix failed. Nothing was changed.');
    } finally {
      setFixing(false);
      setConfirming(false);
    }
  };

  const activeModule = MODULES.find((item) => item.key === module)!;

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex gap-3">
        <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold">Arrears checker (Super Admin only)</p>
          <p>
            Works out what each loan&apos;s arrears should be today from its schedule and payment history, and lists the
            loans that differ. Checking changes nothing. Fixing changes only the loans you tick: a backup is saved first and
            every change is written to the activity log.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {MODULES.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setModule(item.key)}
            className={`rounded-full px-3.5 py-2 text-xs font-bold transition ${
              module === item.key ? 'bg-slate-700 text-white shadow-md' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {item.label}
          </button>
        ))}
        <label className="ml-auto inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          Show all loans (not only problems)
        </label>
        <button
          type="button"
          onClick={() => runCheck()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-cyan-700 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Checking…' : 'Check again'}
        </button>
      </div>

      <p className="text-xs text-slate-500">
        <span className="font-bold text-slate-700">Rule:</span> {activeModule.note}
      </p>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</div>}

      {fixResult && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-2">
          <p className="text-sm font-bold text-emerald-800">
            Fix finished: {fixResult.results.filter((r) => r.result === 'fixed').length} fixed,{' '}
            {fixResult.results.filter((r) => r.result !== 'fixed').length} not changed.
            {fixResult.backup ? ` Backup: ${fixResult.backup}` : ''}
          </p>
          <ul className="text-xs text-emerald-900 space-y-0.5 max-h-40 overflow-y-auto">
            {fixResult.results.map((item) => (
              <li key={item.id}>
                <span className="font-semibold">{item.code}</span>: {item.message}
                {item.before !== undefined && item.after !== undefined ? ` (${money(item.before)} → ${money(item.after)})` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      {result && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Loans checked', value: String(result.summary.loans_checked), sub: `As of ${result.as_of}` },
            { label: 'With a problem', value: String(result.summary.loans_with_problem), sub: `${result.summary.can_fix} can be fixed here` },
            { label: 'Stored arrears (problem loans)', value: money(result.summary.stored_total), sub: `Expected ${money(result.summary.expected_total)}` },
            { label: 'Difference (stored − expected)', value: money(result.summary.difference_total), sub: result.summary.difference_total > 0 ? 'Stored is too high' : result.summary.difference_total < 0 ? 'Stored is too low' : 'No difference' },
          ].map((card) => (
            <div key={card.label} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{card.label}</p>
              <p className="mt-1 text-lg font-extrabold text-slate-800 tabular-nums">{card.value}</p>
              <p className="text-xs text-slate-500">{card.sub}</p>
            </div>
          ))}
        </div>
      )}

      {result && (
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search loan, customer, branch…"
              className="w-full bg-transparent text-sm text-black placeholder:text-slate-500 outline-none"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left">
                    <input type="checkbox" checked={allFixableSelected} onChange={toggleAll} disabled={fixableRows.length === 0} title="Select all that can be fixed" />
                  </th>
                  <th className="px-3 py-2 text-left">Loan</th>
                  <th className="px-3 py-2 text-left">Customer</th>
                  <th className="px-3 py-2 text-left">Branch</th>
                  <th className="px-3 py-2 text-right">Stored</th>
                  <th className="px-3 py-2 text-right">Expected</th>
                  <th className="px-3 py-2 text-right">Difference</th>
                  <th className="px-3 py-2 text-left">Next due date</th>
                  <th className="px-3 py-2 text-left">Problem</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-3 py-10 text-center text-sm text-slate-500">
                      {loading ? 'Checking…' : (
                        <span className="inline-flex items-center gap-2 font-semibold text-emerald-700">
                          <CheckCircle2 className="h-4 w-4" /> No problems found.
                        </span>
                      )}
                    </td>
                  </tr>
                )}
                {rows.map((row) => {
                  const open = !!expanded[row.id];
                  const dueChanged = row.expected_due_date && row.stored_due_date !== row.expected_due_date;
                  return (
                    <Fragment key={row.id}>
                      <tr className={`border-t border-slate-100 ${row.problem ? 'text-black' : 'text-slate-500'}`}>
                        <td className="px-3 py-2 align-top">
                          <input
                            type="checkbox"
                            disabled={!row.can_fix || !row.problem}
                            checked={!!selected[row.id]}
                            onChange={(e) => setSelected((prev) => ({ ...prev, [row.id]: e.target.checked }))}
                            title={row.can_fix ? 'Select to fix' : row.fix_note || 'Cannot be fixed here'}
                          />
                        </td>
                        <td className="px-3 py-2 align-top">
                          <button type="button" onClick={() => setExpanded((prev) => ({ ...prev, [row.id]: !open }))} className="inline-flex items-center gap-1 font-bold text-slate-800 hover:text-cyan-700">
                            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                            {row.code}
                          </button>
                          <div className="pl-5 text-[11px] text-slate-500">{row.status}</div>
                        </td>
                        <td className="px-3 py-2 align-top">{row.customer || '-'}</td>
                        <td className="px-3 py-2 align-top">{row.branch || '-'}</td>
                        <td className="px-3 py-2 align-top text-right tabular-nums">{money(row.stored)}</td>
                        <td className="px-3 py-2 align-top text-right tabular-nums font-semibold">{money(row.expected)}</td>
                        <td className={`px-3 py-2 align-top text-right tabular-nums font-bold ${(row.difference ?? 0) > 0.01 ? 'text-rose-600' : (row.difference ?? 0) < -0.01 ? 'text-amber-600' : ''}`}>
                          {money(row.difference)}
                        </td>
                        <td className="px-3 py-2 align-top whitespace-nowrap">
                          {dueChanged ? (
                            <span>
                              {row.stored_due_date || '-'} → <span className="font-semibold">{row.expected_due_date}</span>
                            </span>
                          ) : (
                            row.stored_due_date || '-'
                          )}
                        </td>
                        <td className="px-3 py-2 align-top">
                          {row.problem ? <span className="font-semibold text-rose-700">{row.problem}</span> : <span>OK</span>}
                          {row.warnings.length > 0 && (
                            <span className="ml-1 inline-flex items-center text-amber-600" title={row.warnings.join('\n')}>
                              <AlertTriangle className="h-3.5 w-3.5" />
                            </span>
                          )}
                          {row.problem && !row.can_fix && <div className="text-[11px] font-semibold text-slate-500">Cannot fix here</div>}
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-slate-50/70">
                          <td />
                          <td colSpan={8} className="px-3 py-2 text-[12px] text-black space-y-1">
                            <p className="font-bold text-slate-800">How the expected value is worked out</p>
                            <ul className="list-disc pl-5 space-y-0.5">
                              {row.explanation.map((line, index) => (
                                <li key={index}>{line}</li>
                              ))}
                            </ul>
                            {row.warnings.map((line, index) => (
                              <p key={`w-${index}`} className="font-semibold text-amber-700">⚠ {line}</p>
                            ))}
                            {row.fix_note && <p className="font-semibold text-slate-600">{row.fix_note}</p>}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {result && selectedRows.length > 0 && (
        <div className="rounded-xl border border-slate-300 bg-white p-4 space-y-3">
          <p className="text-sm font-bold text-slate-800">
            {selectedRows.length} loan(s) selected. Arrears will change by {money(-selectedDifference)} in total.
          </p>
          <label className="block text-xs font-semibold text-slate-600">
            Reason (saved in the activity log)
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              placeholder="e.g. Night job did not run 2026-12-14 to 2026-12-18"
            />
          </label>
          {!confirming ? (
            <button
              type="button"
              disabled={reason.trim().length < 5}
              onClick={() => setConfirming(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              <Wrench className="h-3.5 w-3.5" /> Fix selected loans
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2">
              <span className="text-xs font-bold text-rose-800">
                Change the arrears of {selectedRows.length} customer loan(s)? A backup is saved first.
              </span>
              <button type="button" onClick={runFix} disabled={fixing} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60">
                {fixing ? 'Fixing…' : 'Yes, fix now'}
              </button>
              <button type="button" onClick={() => setConfirming(false)} disabled={fixing} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700">
                Cancel
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
