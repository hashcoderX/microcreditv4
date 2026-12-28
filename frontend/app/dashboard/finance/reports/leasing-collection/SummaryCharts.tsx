'use client';

import { ChartCard, RankBars, SERIES, SplitBar, TimeColumns, TYPE_COLORS, money } from '@/app/components/charts/SnapshotCharts';

/**
 * Summary snapshot charts for the Finance / Leasing Collection Report (shared pieces in SnapshotCharts).
 * Interest / Capital = categorical slots 1 and 2; Leasing / Speed Draft = TYPE_COLORS (validated pair).
 */

export type DayPoint = { key: string; amount: number; interest: number; capital: number; payments: number };
export type CollectorPoint = { key: string; amount: number; payments: number };

const shortDate = (value: string) => {
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat('en-LK', { month: 'short', day: '2-digit' }).format(parsed);
};

export default function SummaryCharts(props: {
  days: DayPoint[];
  collectors: CollectorPoint[];
  interest: number;
  capital: number;
  leasingAmount: number;
  leasingCount: number;
  draftAmount: number;
  draftCount: number;
  rebate: number;
}) {
  const { days, collectors, interest, capital, leasingAmount, leasingCount, draftAmount, draftCount, rebate } = props;
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-4">
      <div className="lg:col-span-2">
        <ChartCard title="Daily collection" note="Cash received each day in the period">
          <TimeColumns
            points={days}
            formatKey={shortDate}
            emptyText="No payments in this period."
            detail={(day) => `${day.payments} payment(s) · Interest ${money(day.interest)} · Capital ${money(day.capital)}`}
          />
        </ChartCard>
      </div>
      <ChartCard title="Interest and capital" note={rebate > 0 ? `Early settlement deductions: ${money(rebate)} (not cash)` : 'Parts of the money collected'}>
        <SplitBar
          parts={[
            { label: 'Interest (profit)', value: interest, color: SERIES[0] },
            { label: 'Capital', value: capital, color: SERIES[1] },
          ]}
        />
      </ChartCard>
      <ChartCard title="Leasing and Speed Draft" note="Money collected by finance type">
        <SplitBar
          parts={[
            { label: 'Leasing', value: leasingAmount, color: TYPE_COLORS.leasing, extra: `${leasingCount} pay.` },
            { label: 'Speed Draft', value: draftAmount, color: TYPE_COLORS.speed_draft, extra: `${draftCount} pay.` },
          ]}
        />
      </ChartCard>
      <div className="lg:col-span-2 2xl:col-span-4">
        <ChartCard title="By collector" note="Amount collected · number of payments">
          <RankBars rows={collectors.map((c) => ({ key: c.key, amount: c.amount, count: c.payments }))} countLabel="payment(s)" emptyText="No payments in this period." />
        </ChartCard>
      </div>
    </div>
  );
}
