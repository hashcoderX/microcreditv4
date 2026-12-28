'use client';

import axios from 'axios';
import { useEffect, useState } from 'react';

// Branch / business snapshot: Microfinance, Finance / Leasing, Mortgage, Savings & Deposits,
// and income / expenses. Figures come from GET /companies/{id}/branch-snapshot (one branch) or
// GET /reports/business-snapshot (all branches added together + one row per branch). Both reuse the
// same server rules as the product summary pages and the Accounting Overview.

type ProductSnapshot = {
  active_loans?: number;
  active_mortgages?: number;
  loans_in_arrears?: number;
  mortgages_in_arrears?: number;
  total_outstanding?: number;
  total_arrears?: number;
  asset_value?: number;
  imagine_profit?: number;
  today_collection?: number;
  today_profit?: number;
  today_payments?: number;
  month_collection?: number;
  month_profit?: number;
  month_payments?: number;
  by_type?: Record<string, { loans?: number; outstanding?: number }>;
};

type SavingsMovement = {
  deposits?: number;
  withdrawals?: number;
  net_inflow?: number;
  interest_credited?: number;
  entries?: number;
};

type IncomeExpense = {
  income?: {
    interest_income?: number;
    processing_fees?: number;
    penalty_income?: number;
    other_income?: number;
    total_income?: number;
  };
  expenses?: {
    salaries?: number;
    office_expenses?: number;
    fuel_expenses?: number;
    marketing_expenses?: number;
    refund_expenses?: number;
    total_expenses?: number;
  };
  net_profit?: number;
};

type SnapshotResponse = {
  as_of?: string;
  month_start?: string;
  microfinance?: ProductSnapshot;
  finance?: ProductSnapshot;
  mortgage?: ProductSnapshot;
  savings?: {
    accounts?: number;
    total_balance?: number;
    by_type?: Record<string, { accounts?: number; balance?: number }>;
    today?: SavingsMovement;
    month?: SavingsMovement;
  };
  today?: IncomeExpense;
  month?: IncomeExpense;
  // Only in the business snapshot (all branches).
  branch_count?: number;
  branches?: BranchRow[];
};

type BranchRow = {
  branch_id: number;
  branch_name: string;
  running_loans?: number;
  total_outstanding?: number;
  asset_value?: number;
  total_arrears?: number;
  month_collection?: number;
  month_income?: number;
  month_expenses?: number;
  month_net_profit?: number;
  savings_balance?: number;
};

type Tile = {
  key: string;
  label: string;
  value: string;
  sub?: string;
  tone: string;
};

const money = (value: unknown) =>
  new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(
    Number(value || 0)
  );

const count = (value: unknown) => Number(value || 0).toLocaleString('en-LK');

const SAVINGS_TYPE_LABELS: Record<string, string> = {
  savings: 'Savings',
  investment: 'Investment',
  fixed_deposit: 'Fixed Deposit',
  current: 'Current',
};

function productTiles(prefix: string, data: ProductSnapshot | undefined, unit: 'loans' | 'mortgages'): Tile[] {
  const running = unit === 'mortgages' ? data?.active_mortgages : data?.active_loans;
  const late = unit === 'mortgages' ? data?.mortgages_in_arrears : data?.loans_in_arrears;
  return [
    {
      key: `${prefix}_outstanding`,
      label: 'Total Outstanding Amount',
      value: money(data?.total_outstanding),
      sub: `${count(running)} running ${unit}`,
      tone: 'bg-orange-500',
    },
    { key: `${prefix}_today_collection`, label: 'Today Collection', value: money(data?.today_collection), sub: `${count(data?.today_payments)} payments`, tone: 'bg-blue-500' },
    { key: `${prefix}_asset_value`, label: 'Asset Value Total', value: money(data?.asset_value), sub: 'Capital still owed', tone: 'bg-lime-500' },
    { key: `${prefix}_month_collection`, label: 'Month Collection', value: money(data?.month_collection), sub: `${count(data?.month_payments)} payments`, tone: 'bg-indigo-500' },
    { key: `${prefix}_imagine_profit`, label: 'Imagine Profit', value: money(data?.imagine_profit), sub: 'Contract interest on running loans', tone: 'bg-emerald-500' },
    { key: `${prefix}_today_profit`, label: 'Today Profit', value: money(data?.today_profit), tone: 'bg-teal-500' },
    { key: `${prefix}_month_profit`, label: 'Month Profit', value: money(data?.month_profit), tone: 'bg-sky-500' },
    {
      key: `${prefix}_arrears`,
      label: 'Total Arrears',
      value: money(data?.total_arrears),
      sub: late !== undefined ? `${count(late)} ${unit} late` : undefined,
      tone: 'bg-rose-500',
    },
  ];
}

function TileGrid({ tiles }: { tiles: Tile[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map((item) => (
        <div key={item.key} className="rounded-lg border border-cyan-100 bg-white p-4">
          <div className={`mb-3 h-1.5 w-20 rounded-full ${item.tone}`} />
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{item.label}</p>
          <p className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">{item.value}</p>
          {item.sub ? <p className="mt-1 text-xs text-slate-500">{item.sub}</p> : null}
        </div>
      ))}
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-slate-50/40 p-4">
      <div className="mb-3">
        <h4 className="text-sm font-bold text-slate-900">{title}</h4>
        {note ? <p className="mt-0.5 text-xs text-slate-500">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

function BreakdownTable({ title, rows, total }: { title: string; rows: Array<[string, unknown]>; total: [string, unknown] }) {
  return (
    <div className="rounded-lg border border-cyan-100 bg-white">
      <p className="border-b border-slate-100 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
      <table className="w-full text-sm">
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label} className="border-b border-slate-50 last:border-0">
              <td className="px-4 py-1.5 text-slate-600">{label}</td>
              <td className="px-4 py-1.5 text-right tabular-nums text-slate-900">{money(value)}</td>
            </tr>
          ))}
          <tr className="border-t border-slate-200 bg-slate-50 font-bold">
            <td className="px-4 py-2 text-slate-900">{total[0]}</td>
            <td className="px-4 py-2 text-right tabular-nums text-slate-900">{money(total[1])}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export default function BranchSnapshot({
  branchId,
  token,
  apiBase,
  onOpenBranch,
}: {
  // A branch id shows that branch; 'all' shows the whole business (every branch the user may see).
  branchId: number | 'all';
  token: string;
  apiBase: string;
  onOpenBranch?: (branchId: number) => void;
}) {
  const isBusiness = branchId === 'all';
  const endpoint = isBusiness ? `${apiBase}/reports/business-snapshot` : `${apiBase}/companies/${branchId}/branch-snapshot`;
  const scopeWord = isBusiness ? 'business' : 'branch';
  const [data, setData] = useState<SnapshotResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [reloadKey, setReloadKey] = useState(0);

  // State changes only inside the request callbacks (no synchronous setState in the effect).
  useEffect(() => {
    if (!token || !branchId) return;
    let active = true;
    axios
      .get(endpoint, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      })
      .then((response) => {
        if (!active) return;
        setData((response.data || null) as SnapshotResponse | null);
        setError('');
      })
      .catch((err: unknown) => {
        if (!active) return;
        const message =
          axios.isAxiosError(err) && typeof err.response?.data?.message === 'string'
            ? err.response.data.message
            : 'Failed to load the branch snapshot.';
        setError(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [endpoint, branchId, token, reloadKey]);

  const load = () => {
    setLoading(true);
    setReloadKey((key) => key + 1);
  };

  const mf = data?.microfinance;
  const fin = data?.finance;
  const mort = data?.mortgage;
  const savings = data?.savings;
  const month = data?.month;
  const today = data?.today;

  const overallTiles: Tile[] = data
    ? [
        {
          key: 'all_outstanding',
          label: 'Total Outstanding (All Loans)',
          value: money(Number(mf?.total_outstanding || 0) + Number(fin?.total_outstanding || 0) + Number(mort?.total_outstanding || 0)),
          sub: 'Microfinance + Finance / Leasing + Mortgage',
          tone: 'bg-orange-500',
        },
        {
          key: 'all_asset_value',
          label: 'Asset Value Total (All Loans)',
          value: money(Number(mf?.asset_value || 0) + Number(fin?.asset_value || 0) + Number(mort?.asset_value || 0)),
          sub: 'Capital still owed',
          tone: 'bg-lime-500',
        },
        {
          key: 'all_month_collection',
          label: 'Month Collection (All Loans)',
          value: money(Number(mf?.month_collection || 0) + Number(fin?.month_collection || 0) + Number(mort?.month_collection || 0)),
          sub: `Today: ${money(Number(mf?.today_collection || 0) + Number(fin?.today_collection || 0) + Number(mort?.today_collection || 0))}`,
          tone: 'bg-indigo-500',
        },
        {
          key: 'all_arrears',
          label: 'Total Arrears (All Loans)',
          value: money(Number(mf?.total_arrears || 0) + Number(fin?.total_arrears || 0) + Number(mort?.total_arrears || 0)),
          tone: 'bg-rose-500',
        },
        { key: 'month_income', label: 'Month Income', value: money(month?.income?.total_income), sub: `Today: ${money(today?.income?.total_income)}`, tone: 'bg-emerald-500' },
        { key: 'month_expenses', label: 'Month Expenses', value: money(month?.expenses?.total_expenses), sub: `Today: ${money(today?.expenses?.total_expenses)}`, tone: 'bg-amber-500' },
        { key: 'month_net_profit', label: 'Month Net Profit', value: money(month?.net_profit), sub: 'Income − expenses', tone: 'bg-teal-500' },
        { key: 'savings_balance', label: 'Savings & Deposits Held', value: money(savings?.total_balance), sub: `${count(savings?.accounts)} accounts`, tone: 'bg-cyan-500' },
      ]
    : [];

  const savingsTypeTiles: Tile[] = Object.entries(savings?.by_type || {}).map(([type, row]) => ({
    key: `savings_type_${type}`,
    label: `${SAVINGS_TYPE_LABELS[type] || type} Balance`,
    value: money(row?.balance),
    sub: `${count(row?.accounts)} accounts`,
    tone: 'bg-cyan-500',
  }));

  const savingsTiles: Tile[] = [
    ...savingsTypeTiles,
    { key: 'savings_month_deposits', label: 'Month Deposits', value: money(savings?.month?.deposits), sub: `Today: ${money(savings?.today?.deposits)}`, tone: 'bg-emerald-500' },
    { key: 'savings_month_withdrawals', label: 'Month Withdrawals', value: money(savings?.month?.withdrawals), sub: `Today: ${money(savings?.today?.withdrawals)}`, tone: 'bg-rose-500' },
    { key: 'savings_month_net', label: 'Month Net Inflow', value: money(savings?.month?.net_inflow), sub: 'Deposits − withdrawals', tone: 'bg-indigo-500' },
    { key: 'savings_month_interest', label: 'Month Interest Credited', value: money(savings?.month?.interest_credited), sub: 'Interest paid to customers', tone: 'bg-amber-500' },
  ];

  const leasing = fin?.by_type?.leasing;
  const speedDraft = fin?.by_type?.speed_draft;

  return (
    <div className="mb-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-lg">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900">
            {isBusiness ? 'Business Summary' : 'Branch Snapshot'}
            {isBusiness && data?.branch_count ? (
              <span className="ml-2 text-xs font-semibold text-slate-500">
                ({count(data.branch_count)} {data.branch_count === 1 ? 'branch' : 'branches'})
              </span>
            ) : null}
          </h3>
          <p className="text-xs text-slate-500">
            {data?.as_of
              ? `Today = ${data.as_of}. Month = ${data.month_start} to ${data.as_of}. Outstanding and arrears are as of now.`
              : `Microfinance, Finance / Leasing, Mortgage, Savings & Deposits, income and expenses for this ${scopeWord}.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-xs font-semibold text-cyan-700">Live Snapshot</span>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
      </div>

      {error ? (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      ) : loading && !data ? (
        <p className="py-6 text-sm text-slate-500">Loading branch snapshot…</p>
      ) : data ? (
        <div className="space-y-5">
          <Section
            title="Overall"
            note={isBusiness ? 'All products of all branches together.' : 'All products together for this branch.'}
          >
            <TileGrid tiles={overallTiles} />
          </Section>

          <Section
            title="Branch Income & Expenses"
            note="Income = interest and penalties earned on loan payments, plus processing fees. Expenses = entries in Accounting → Expenses, plus finance refunds. Same rules as the Accounting Overview."
          >
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <BreakdownTable
                title="Income this month"
                rows={[
                  ['Interest income', month?.income?.interest_income],
                  ['Penalty income', month?.income?.penalty_income],
                  ['Processing fees', month?.income?.processing_fees],
                  ['Other income', month?.income?.other_income],
                ]}
                total={['Total income', month?.income?.total_income]}
              />
              <BreakdownTable
                title="Expenses this month"
                rows={[
                  ['Salaries', month?.expenses?.salaries],
                  ['Office expenses', month?.expenses?.office_expenses],
                  ['Fuel / transport', month?.expenses?.fuel_expenses],
                  ['Marketing', month?.expenses?.marketing_expenses],
                  ['Refunds', month?.expenses?.refund_expenses],
                ]}
                total={['Total expenses', month?.expenses?.total_expenses]}
              />
            </div>
            {Number(month?.expenses?.total_expenses || 0) === 0 ? (
              <p className="mt-3 text-xs text-amber-700">
                No expenses are recorded for this month. Add them in Accounting → Expenses, or the net profit will look higher than it is.
              </p>
            ) : null}
          </Section>

          <Section title="Microfinance" note="Running (approved) loans. Paid-off loans owe nothing.">
            <TileGrid tiles={productTiles('mf', mf, 'loans')} />
          </Section>

          <Section
            title="Finance / Leasing"
            note={`Active contracts. Leasing: ${count(leasing?.loans)} (${money(leasing?.outstanding)} still owed) · Speed Draft: ${count(speedDraft?.loans)} (${money(speedDraft?.outstanding)} still owed).`}
          >
            <TileGrid tiles={productTiles('fin', fin, 'loans')} />
          </Section>

          <Section title="Mortgage" note="Running mortgages. Arrears follow the contract dates.">
            <TileGrid tiles={productTiles('mort', mort, 'mortgages')} />
          </Section>

          <Section title="Savings & Deposits" note="Money customers keep with the branch. It is owed back to them, so it is not income.">
            <TileGrid tiles={savingsTiles} />
          </Section>

          {isBusiness && (data.branches || []).length > 0 ? (
            <Section title="Branch Comparison" note="One row per branch. The total row equals the Overall figures above.">
              <div className="overflow-x-auto rounded-lg border border-cyan-100 bg-white">
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="px-4 py-2 text-left font-semibold">Branch</th>
                      <th className="px-4 py-2 text-right font-semibold">Running loans</th>
                      <th className="px-4 py-2 text-right font-semibold">Outstanding</th>
                      <th className="px-4 py-2 text-right font-semibold">Asset value</th>
                      <th className="px-4 py-2 text-right font-semibold">Arrears</th>
                      <th className="px-4 py-2 text-right font-semibold">Month collection</th>
                      <th className="px-4 py-2 text-right font-semibold">Month income</th>
                      <th className="px-4 py-2 text-right font-semibold">Month expenses</th>
                      <th className="px-4 py-2 text-right font-semibold">Net profit</th>
                      <th className="px-4 py-2 text-right font-semibold">Savings held</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.branches || []).map((row) => (
                      <tr key={row.branch_id} className="border-t border-slate-100 hover:bg-slate-50/70">
                        <td className="px-4 py-2 font-semibold text-slate-900">
                          {onOpenBranch ? (
                            <button type="button" onClick={() => onOpenBranch(row.branch_id)} className="text-left text-teal-700 hover:underline">
                              {row.branch_name}
                            </button>
                          ) : (
                            row.branch_name
                          )}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums">{count(row.running_loans)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{money(row.total_outstanding)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{money(row.asset_value)}</td>
                        <td className="px-4 py-2 text-right tabular-nums text-rose-700">{money(row.total_arrears)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{money(row.month_collection)}</td>
                        <td className="px-4 py-2 text-right tabular-nums text-emerald-700">{money(row.month_income)}</td>
                        <td className="px-4 py-2 text-right tabular-nums text-amber-700">{money(row.month_expenses)}</td>
                        <td className="px-4 py-2 text-right font-semibold tabular-nums">{money(row.month_net_profit)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{money(row.savings_balance)}</td>
                      </tr>
                    ))}
                    {(data.branches || []).length > 1 ? (
                      <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold">
                        <td className="px-4 py-2 text-slate-900">Total</td>
                        {(['running_loans', 'total_outstanding', 'asset_value', 'total_arrears', 'month_collection', 'month_income', 'month_expenses', 'month_net_profit', 'savings_balance'] as const).map((field) => {
                          const total = (data.branches || []).reduce((sum, row) => sum + Number(row[field] || 0), 0);
                          return (
                            <td key={field} className="px-4 py-2 text-right tabular-nums">
                              {field === 'running_loans' ? count(total) : money(total)}
                            </td>
                          );
                        })}
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </Section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
