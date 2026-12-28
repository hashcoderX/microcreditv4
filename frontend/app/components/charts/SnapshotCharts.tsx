'use client';

import { useState, type ReactNode } from 'react';

/**
 * Small chart pieces for report "Summary" snapshots. Plain divs, no chart library.
 * Colors: dataviz reference palette, light mode, categorical slots in fixed order (validated adjacent pairs).
 * Some slots are below 3:1 on white, so every chart also shows its values as text (relief rule).
 */

export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'] as const;
export const TYPE_COLORS = { leasing: '#00b894', speed_draft: '#6a4ce2' } as const;

export const money = (value: number) =>
  Number(value || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = (value: number) => Number(value || 0).toLocaleString('en-LK', { notation: 'compact', maximumFractionDigits: 1 });
const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);

export function ChartCard({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 min-w-0">
      <p className="text-sm font-semibold text-slate-900">{title}</p>
      {note ? <p className="mt-0.5 text-xs text-slate-500">{note}</p> : null}
      <div className="mt-3">{children}</div>
    </div>
  );
}

export type SplitPart = { label: string; value: number; color: string; extra?: string };

/** One 100% stacked bar with a legend that names every part (value + share). */
export function SplitBar({ parts }: { parts: SplitPart[] }) {
  const total = parts.reduce((acc, part) => acc + Math.max(part.value, 0), 0);
  const [hover, setHover] = useState<number | null>(null);
  return (
    <div>
      <div
        className="flex h-5 w-full gap-[2px] overflow-hidden rounded bg-slate-100"
        role="img"
        aria-label={parts.map((p) => `${p.label} ${money(p.value)}`).join(', ')}
      >
        {total > 0
          ? parts.map((part, index) =>
              part.value > 0 ? (
                <div
                  key={part.label}
                  onMouseEnter={() => setHover(index)}
                  onMouseLeave={() => setHover(null)}
                  className="h-full transition-opacity first:rounded-l last:rounded-r"
                  style={{ width: `${pct(part.value, total)}%`, backgroundColor: part.color, opacity: hover === null || hover === index ? 1 : 0.45 }}
                  title={`${part.label}: LKR ${money(part.value)} (${pct(part.value, total).toFixed(1)}%)`}
                />
              ) : null
            )
          : null}
      </div>
      <ul className="mt-3 space-y-1.5">
        {parts.map((part, index) => (
          <li
            key={part.label}
            onMouseEnter={() => setHover(index)}
            onMouseLeave={() => setHover(null)}
            className="flex items-center justify-between gap-3 text-sm"
          >
            <span className="flex items-center gap-2 text-slate-700">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: part.color }} aria-hidden="true" />
              {part.label}
              {part.extra ? <span className="text-xs text-slate-500">{part.extra}</span> : null}
            </span>
            <span className="tabular-nums text-slate-900">
              <span className="font-semibold">{money(part.value)}</span>
              <span className="ml-2 text-xs text-slate-500">{pct(part.value, total).toFixed(1)}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type ColumnPoint = { key: string; amount: number };

/** Columns over time (one series) with a hover read-out above the plot. */
export function TimeColumns<T extends ColumnPoint>({
  points,
  formatKey,
  detail,
  emptyText = 'No data in this period.',
}: {
  points: T[];
  formatKey: (key: string) => string;
  detail: (point: T) => ReactNode;
  emptyText?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...points.map((point) => point.amount), 0);
  const active = hover !== null ? points[hover] : null;
  const labelEvery = Math.max(1, Math.ceil(points.length / 8));

  if (points.length === 0 || max <= 0) {
    return <p className="py-10 text-center text-sm text-slate-500">{emptyText}</p>;
  }

  return (
    <div>
      <div className="mb-2 min-h-10 text-xs text-slate-600">
        {active ? (
          <>
            <span className="font-semibold text-slate-900">{formatKey(active.key)}</span> · LKR {money(active.amount)}
            <div>{detail(active)}</div>
          </>
        ) : (
          <p>Point at a column to see its total.</p>
        )}
      </div>
      <div className="relative h-44">
        {[1, 0.5].map((level) => (
          <div key={level} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-slate-200" style={{ bottom: `${level * 100}%` }}>
            <span className="absolute -top-2 left-0 bg-white pr-1 text-[10px] text-slate-400">{compact(max * level)}</span>
          </div>
        ))}
        <div className="absolute inset-x-0 bottom-0 border-t border-slate-300" />
        <div className="absolute inset-0 flex items-end gap-[2px] pl-8">
          {points.map((point, index) => (
            <div key={point.key} className="flex h-full flex-1 items-end" onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)}>
              <div
                className="w-full rounded-t-[4px] transition-opacity"
                style={{
                  height: `${Math.max(pct(point.amount, max), point.amount > 0 ? 1.5 : 0)}%`,
                  backgroundColor: SERIES[0],
                  opacity: hover === null || hover === index ? 1 : 0.5,
                }}
                aria-label={`${formatKey(point.key)}: LKR ${money(point.amount)}`}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1 flex gap-[2px] pl-8 text-[10px] text-slate-500">
        {points.map((point, index) => (
          <div key={point.key} className="flex-1 truncate text-center">
            {index % labelEvery === 0 || index === points.length - 1 ? formatKey(point.key) : ''}
          </div>
        ))}
      </div>
    </div>
  );
}

export type RankPoint = { key: string; amount: number; count: number };

/** Horizontal bars (one series, sorted by the caller), top N + "Other". */
export function RankBars({ rows, top = 6, countLabel = '', emptyText = 'No data in this period.' }: { rows: RankPoint[]; top?: number; countLabel?: string; emptyText?: string }) {
  const head = rows.slice(0, top);
  const rest = rows.slice(top);
  const list = rest.length
    ? [...head, { key: `Other (${rest.length})`, amount: rest.reduce((a, r) => a + r.amount, 0), count: rest.reduce((a, r) => a + r.count, 0) }]
    : head;
  const max = Math.max(...list.map((row) => row.amount), 0);
  if (list.length === 0 || max <= 0) {
    return <p className="py-10 text-center text-sm text-slate-500">{emptyText}</p>;
  }
  return (
    <ul className="space-y-2.5">
      {list.map((row) => (
        <li key={row.key} title={`${row.key}: LKR ${money(row.amount)} · ${row.count} ${countLabel}`.trim()}>
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="truncate font-medium text-slate-700">{row.key}</span>
            <span className="tabular-nums text-slate-900">
              <span className="font-semibold">{money(row.amount)}</span>
              <span className="ml-1 text-slate-500">· {row.count}</span>
            </span>
          </div>
          <div className="mt-1 h-2.5 w-full rounded-r bg-slate-100">
            <div className="h-full rounded-r-[4px]" style={{ width: `${Math.max(pct(row.amount, max), 1)}%`, backgroundColor: SERIES[0] }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
