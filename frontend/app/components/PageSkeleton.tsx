/**
 * Loading placeholders that match the dashboard style (grey blocks in the shape of the page).
 * Used instead of spinners on inner pages.
 */

/** Full page: header bar, a row of summary cards and a table block. */
export default function PageSkeleton() {
  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6" aria-busy="true" aria-label="Loading">
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-4">
          <div className="space-y-2">
            <div className="h-3 w-24 animate-pulse rounded bg-slate-200" />
            <div className="h-5 w-56 animate-pulse rounded bg-slate-200" />
          </div>
          <div className="h-8 w-24 animate-pulse rounded-md bg-slate-200" />
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="h-3 w-20 animate-pulse rounded bg-slate-200" />
              <div className="mt-3 h-6 w-28 animate-pulse rounded bg-slate-200" />
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="h-4 w-40 animate-pulse rounded bg-slate-200" />
          <div className="mt-4 space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-9 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Inside a card or panel: a few grey lines. */
export function InlineSkeleton({ lines = 4 }: { lines?: number }) {
  return (
    <div className="w-full space-y-2.5 py-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }).map((_, i) => (
        <div
          key={i}
          className="h-3.5 animate-pulse rounded bg-slate-200"
          style={{ width: `${100 - (i % 3) * 15}%` }}
        />
      ))}
    </div>
  );
}
