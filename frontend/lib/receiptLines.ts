import type { CollectionReceipt } from '@/app/components/collections/CollectionReceiptBill';
import type { ReceiptLine } from '@/lib/printerDevices';
import { SOFTWARE_CREDIT } from '@/lib/softwareCredit';

export type ReceiptCompany = {
  name?: string;
  address?: string;
  contactNo?: string;
};

function amount(value: unknown): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.00';
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function date(value: string | null | undefined): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** The same bill as CollectionReceiptBill, as text lines for receipt printers (ESC/POS). */
export function collectionReceiptLines(receipt: CollectionReceipt, company: ReceiptCompany): ReceiptLine[] {
  const lines: ReceiptLine[] = [
    { kind: 'text', text: (company.name || 'BMS Collection Center').toUpperCase(), align: 'center', bold: true },
  ];
  if (company.address) lines.push({ kind: 'text', text: company.address, align: 'center' });
  if (company.contactNo) lines.push({ kind: 'text', text: `Contact: ${company.contactNo}`, align: 'center' });
  lines.push({ kind: 'text', text: 'OFFICIAL COLLECTION RECEIPT', align: 'center', bold: true });
  if (receipt.product_label) lines.push({ kind: 'text', text: receipt.product_label, align: 'center' });
  if (receipt.is_copy) lines.push({ kind: 'text', text: '*** COPY - DUPLICATE BILL ***', align: 'center', bold: true });

  lines.push(
    { kind: 'divider' },
    { kind: 'row', label: 'Bill No', value: receipt.bill_no },
    { kind: 'row', label: 'Date', value: date(receipt.payment_date) },
    { kind: 'row', label: 'Reference', value: receipt.reference },
    { kind: 'row', label: 'Customer', value: receipt.customer_name || '-', bold: true },
    { kind: 'row', label: 'Customer No', value: receipt.customer_no || '-' },
    { kind: 'row', label: 'Product', value: receipt.loan_product || '-' },
    { kind: 'divider' },
    { kind: 'text', text: receipt.is_copy ? 'AMOUNT PAID' : 'AMOUNT PAID TODAY', align: 'center' },
    { kind: 'text', text: `LKR ${amount(receipt.paid_amount)}`, align: 'center', bold: true, big: true },
    { kind: 'divider' },
    { kind: 'row', label: 'Principal paid', value: amount(receipt.principal_paid) },
    { kind: 'row', label: 'Interest paid', value: amount(receipt.interest_paid) },
    { kind: 'row', label: 'Penalty paid', value: amount(receipt.penalty_paid) }
  );
  if (receipt.arrears_before !== null && receipt.arrears_before !== undefined) {
    lines.push({ kind: 'row', label: 'Arrears (before)', value: amount(receipt.arrears_before) });
  }
  if (receipt.arrears_after !== null && receipt.arrears_after !== undefined) {
    lines.push({ kind: 'row', label: 'Arrears (after)', value: amount(receipt.arrears_after) });
  }
  lines.push(
    { kind: 'row', label: 'Total paid to date', value: amount(receipt.total_paid_cumulative), bold: true },
    { kind: 'row', label: 'Outstanding balance', value: amount(receipt.outstanding), bold: true },
    { kind: 'row', label: 'Installment', value: amount(receipt.installment_amount) }
  );
  if (!(receipt.is_copy && !receipt.next_due_date)) {
    lines.push({ kind: 'row', label: 'Next due date', value: date(receipt.next_due_date) });
  }
  lines.push({ kind: 'divider' }, { kind: 'row', label: 'Pay type', value: String(receipt.payment_type || '').replace(/_/g, ' ').toUpperCase() });
  if (receipt.payment_reference) lines.push({ kind: 'row', label: 'Reference no', value: receipt.payment_reference });
  if (receipt.note) lines.push({ kind: 'row', label: 'Note', value: receipt.note });

  const printedAt = receipt.printed_at ? new Date(receipt.printed_at).toLocaleString() : new Date().toLocaleString();
  lines.push(
    { kind: 'blank' },
    { kind: 'text', text: receipt.is_copy ? 'Copy of the original bill' : 'Thank you - keep this receipt', align: 'center' },
    { kind: 'text', text: `${receipt.is_copy ? 'Copy printed: ' : ''}${printedAt}`, align: 'center' },
    { kind: 'text', text: SOFTWARE_CREDIT, align: 'center' }
  );
  return lines;
}
