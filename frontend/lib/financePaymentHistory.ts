/**
 * Finance / leasing payment history (one source of truth).
 * Used by the Collections page "Payment History" pop-up and the Customer Payment History report.
 * Input: the GET /api/finances/{id} record (collections + arrears_breakdown).
 */

export type FinanceHistoryCollection = {
  id: number;
  payment_date?: string | null;
  payment_amount?: number | string | null;
  refund_amount?: number | string | null;
  interest_charged?: number | string | null;
  interest_rebate?: number | string | null;
  arrears?: number | string | null;
  remaining_capital?: number | string | null;
  meta?: { model?: string | null } | null;
};

export type FinanceArrearsBreakdown = {
  as_of?: string | null;
  rule?: string | null;
  paid_total?: number | string | null;
  arrears?: number | string | null;
  opening_arrears?: number | string | null;
  schedule_credit?: number | string | null;
  items?: Array<{ due_date?: string | null; amount?: number | string | null }> | null;
  whole_balance_due?: boolean | null;
  schedule_end_date?: string | null;
};

export type FinanceHistoryRecord = {
  product_type?: string | null;
  financed_amount?: number | string | null;
  balance_amount?: number | string | null;
  total_paid_amount?: number | string | null;
  refund_amount?: number | string | null;
  arrears?: number | string | null;
  collections?: FinanceHistoryCollection[] | null;
  arrears_breakdown?: FinanceArrearsBreakdown | null;
};

// One line of the payment history.
export type PaymentHistoryLine = {
  key: string;
  kind: 'payment' | 'draft_arrears' | 'due' | 'contract_end';
  date: string;
  lateDays: number | null;
  paid: number | null;
  refund: number;
  arrearsAdded: number | null;
  arrearsBalance: number;
  balance: number;
};

export type FinancePaymentHistory<T extends FinanceHistoryRecord> = {
  record: T;
  lines: PaymentHistoryLine[];
  isDraft: boolean;
  opening: number;
  totalPaid: number;
  currentBalance: number;
  currentArrears: number;
};

function toNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// Business date (Sri Lanka) as YYYY-MM-DD (never toISOString(): that is the UTC date).
function businessTodayText(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function isFinanceDraftProduct(productType: unknown): boolean {
  return String(productType || '')
    .toLowerCase()
    .replace(/[_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .includes('draft');
}

// Whole days from one YYYY-MM-DD date to another (no time zone shift).
export function daysBetweenDateTexts(from: string, to: string): number | null {
  const a = Date.parse(`${String(from).slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${String(to).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

// Opening (contract) outstanding = what was owed before any collection.
// balance_amount is already net of payments, so add total_paid back.
export function openingOutstandingFor(record: FinanceHistoryRecord | null): number {
  if (!record) return 0;

  if (isFinanceDraftProduct(record.product_type)) {
    const draftValue = toNumber(record.financed_amount);
    if (Number.isFinite(draftValue)) {
      return roundCurrency(Math.max(draftValue, 0));
    }
  }

  const outstanding = toNumber(record.balance_amount);
  const paid = toNumber(record.total_paid_amount);
  if (Number.isFinite(outstanding)) {
    return roundCurrency(Math.max(outstanding, 0) + (Number.isFinite(paid) ? Math.max(paid, 0) : 0));
  }

  const refundable = toNumber(record.refund_amount);
  if (Number.isFinite(refundable)) {
    return roundCurrency(Math.max(refundable, 0));
  }

  const financed = toNumber(record.financed_amount);
  return Number.isFinite(financed) ? roundCurrency(Math.max(financed, 0)) : 0;
}

// Collections oldest first (by payment date, then id).
export function sortCollectionsByDate<C extends { id: number; payment_date?: string | null }>(collections: C[]): C[] {
  return [...collections].sort((a, b) => {
    const aTime = Date.parse(String(a.payment_date || ''));
    const bTime = Date.parse(String(b.payment_date || ''));
    const safeATime = Number.isNaN(aTime) ? 0 : aTime;
    const safeBTime = Number.isNaN(bTime) ? 0 : bTime;
    if (safeATime !== safeBTime) {
      return safeATime - safeBTime;
    }

    return Number(a.id || 0) - Number(b.id || 0);
  });
}

// Loan balance left after each collection, by collection id.
export function collectionBalancesFor(record: FinanceHistoryRecord | null): Map<number, number> {
  const outstandingById = new Map<number, number>();
  if (!record || !Array.isArray(record.collections)) {
    return outstandingById;
  }

  const isDraft = isFinanceDraftProduct(record.product_type);
  const openingOutstanding = roundCurrency(
    openingOutstandingFor(record)
    // Early settlement deductions cleared part of the contract without cash: add them back so
    // the running balance before the settlement is the real one.
    + record.collections.reduce((sum, item) => sum + Math.max(0, Number(item.interest_rebate || 0)), 0)
  );
  let runningPaid = 0;
  for (const item of sortCollectionsByDate(record.collections)) {
    const key = Number(item.id);
    if (!Number.isFinite(key)) {
      continue;
    }

    if (isDraft) {
      outstandingById.set(key, roundCurrency(Math.max(Number(item.remaining_capital || 0), 0)));
      continue;
    }

    // Overpayment is refunded, so only the applied portion reduces the balance.
    const paidNow = Math.max(0, Number(item.payment_amount || 0) - Math.max(0, Number(item.refund_amount || 0))) + Math.max(0, Number(item.interest_rebate || 0));
    runningPaid = roundCurrency(runningPaid + paidNow);
    outstandingById.set(key, roundCurrency(Math.max(openingOutstanding - runningPaid, 0)));
  }

  return outstandingById;
}

/** Every payment, and (leasing) every contract due date, in date order with the arrears and balance after each line. */
export function buildFinancePaymentHistory<T extends FinanceHistoryRecord>(record: T): FinancePaymentHistory<T> {
  const balances = collectionBalancesFor(record);
  const items = sortCollectionsByDate(Array.isArray(record.collections) ? record.collections : []);
  const totalPaid = items.reduce((sum, item) => {
    if (item.meta?.model === 'speed_draft_arrears_added') return sum;
    const applied = Math.max(0, toNumber(item.payment_amount) || 0) - Math.max(0, toNumber(item.refund_amount) || 0);
    return roundCurrency(sum + Math.max(applied, 0));
  }, 0);

  const currentBalance = toNumber(record.balance_amount);
  const lines: PaymentHistoryLine[] = items.map((item) => {
    const isArrearsRow = item.meta?.model === 'speed_draft_arrears_added';
    return {
      key: `c-${item.id}`,
      kind: isArrearsRow ? 'draft_arrears' : 'payment',
      date: String(item.payment_date || ''),
      lateDays: null,
      paid: isArrearsRow ? null : toNumber(item.payment_amount) || 0,
      refund: isArrearsRow ? 0 : Math.max(0, toNumber(item.refund_amount) || 0),
      arrearsAdded: isArrearsRow ? toNumber(item.interest_charged) || 0 : null,
      arrearsBalance: Math.max(0, toNumber(item.arrears) || 0),
      balance: balances.get(Number(item.id)) ?? (toNumber(item.remaining_capital) || 0),
    };
  });

  // Leasing (contract schedule): every contract due date and every payment in date order.
  // Arrears after each line = installments due so far - paid so far, between 0 and the balance owed.
  // Same rule as the server, so the last line equals the loan's arrears.
  const breakdown = record.arrears_breakdown;
  if (breakdown && breakdown.rule === 'contract_schedule' && Array.isArray(breakdown.items)) {
    const asOf = String(breakdown.as_of || businessTodayText());
    const opening = openingOutstandingFor(record);
    const finalArrears = Math.max(0, toNumber(breakdown.arrears) || 0);

    // Which installments are still (partly) unpaid today: payments cover the oldest first.
    let coverage = Math.max(0, toNumber(breakdown.paid_total) || 0);
    const unpaidByIndex = breakdown.items.map((due) => {
      const amount = Math.max(0, toNumber(due.amount) || 0);
      const covered = Math.min(amount, coverage);
      coverage = roundCurrency(coverage - covered);
      return roundCurrency(amount - covered);
    });

    type Event = { date: string; order: number; due?: { amount: number; index: number }; line?: PaymentHistoryLine; paid?: number };
    const events: Event[] = [
      ...lines.map((line, i) => ({
        date: line.date.slice(0, 10),
        order: i,
        line,
        paid: Math.max(0, (line.paid || 0) - line.refund),
      })),
      ...breakdown.items.map((due, index) => ({
        date: String(due.due_date || '').slice(0, 10),
        // A payment on the due date itself is on time, so it is listed before the installment.
        order: 100000 + index,
        due: { amount: Math.max(0, toNumber(due.amount) || 0), index },
      })),
    ].sort((a, b) => (a.date === b.date ? a.order - b.order : a.date < b.date ? -1 : 1));

    let dueSoFar = 0;
    let paidSoFar = 0;
    let running = 0;
    const merged: PaymentHistoryLine[] = [];
    events.forEach((event) => {
      if (event.due) {
        dueSoFar = roundCurrency(dueSoFar + event.due.amount);
      } else {
        paidSoFar = roundCurrency(paidSoFar + (event.paid || 0));
      }
      const balanceAtLine = Math.max(0, roundCurrency(opening - paidSoFar));
      const next = Math.min(balanceAtLine, Math.max(0, roundCurrency(dueSoFar - paidSoFar)));
      if (event.due) {
        const unpaid = unpaidByIndex[event.due.index] || 0;
        const added = roundCurrency(Math.max(0, next - running));
        merged.push({
          key: `d-${event.due.index}-${event.date}`,
          kind: 'due',
          date: event.date,
          lateDays: unpaid > 0.009 ? daysBetweenDateTexts(event.date, asOf) : null,
          paid: null,
          refund: 0,
          // null = this installment was already covered by earlier (advance) payments.
          arrearsAdded: added > 0.009 ? added : null,
          arrearsBalance: next,
          balance: balanceAtLine,
        });
      } else if (event.line) {
        merged.push({ ...event.line, arrearsBalance: next });
      }
      running = next;
    });

    if (breakdown.whole_balance_due && breakdown.schedule_end_date) {
      merged.push({
        key: 'contract-end',
        kind: 'contract_end',
        date: String(breakdown.schedule_end_date),
        lateDays: daysBetweenDateTexts(String(breakdown.schedule_end_date), asOf),
        paid: null,
        refund: 0,
        arrearsAdded: roundCurrency(Math.max(0, finalArrears - running)),
        arrearsBalance: finalArrears,
        balance: Number.isFinite(currentBalance) ? currentBalance : 0,
      });
    }

    lines.splice(0, lines.length, ...merged);
  } else if (breakdown && Array.isArray(breakdown.items)) {
    // Older server response: installments that fell due unpaid since the last payment.
    const finalArrears = Math.max(0, toNumber(breakdown.arrears) || 0);
    const asOf = String(breakdown.as_of || businessTodayText());
    const balanceNow = Number.isFinite(currentBalance) ? currentBalance : 0;
    let running = Math.min(
      finalArrears,
      Math.max(0, roundCurrency((toNumber(breakdown.opening_arrears) || 0) - (toNumber(breakdown.schedule_credit) || 0))),
    );
    breakdown.items.forEach((due, index) => {
      const dueDate = String(due.due_date || '');
      const next = Math.min(finalArrears, roundCurrency(running + Math.max(0, toNumber(due.amount) || 0)));
      lines.push({
        key: `d-${index}-${dueDate}`,
        kind: 'due',
        date: dueDate,
        lateDays: daysBetweenDateTexts(dueDate, asOf),
        paid: null,
        refund: 0,
        arrearsAdded: roundCurrency(next - running),
        arrearsBalance: next,
        balance: balanceNow,
      });
      running = next;
    });

    if (breakdown.whole_balance_due && breakdown.schedule_end_date) {
      lines.push({
        key: 'contract-end',
        kind: 'contract_end',
        date: String(breakdown.schedule_end_date),
        lateDays: daysBetweenDateTexts(String(breakdown.schedule_end_date), asOf),
        paid: null,
        refund: 0,
        arrearsAdded: roundCurrency(Math.max(0, finalArrears - running)),
        arrearsBalance: finalArrears,
        balance: balanceNow,
      });
    }
  }

  const arrearsNow = toNumber(record.arrears);
  return {
    record,
    lines,
    isDraft: isFinanceDraftProduct(record.product_type),
    opening: openingOutstandingFor(record),
    totalPaid,
    currentBalance,
    currentArrears: Number.isFinite(arrearsNow) ? Math.max(arrearsNow, 0) : 0,
  };
}
