<?php

namespace App\Services\Microfinance;

use App\Models\MicrofinanceLoanProduct;
use App\Models\MicrofinanceLoanRequest;
use Illuminate\Support\Facades\DB;

/**
 * Loan & Microfinance Detailed Report: one row per loan, with the loan product preview.
 *
 * Rules (baseprompt section 4, same as PortfolioTotals):
 *  - Collected = all payments, penalties included. Cancelled (soft-deleted) payments are left out.
 *  - Still owed = refundable - collected, for ACTIVE loans (approved) only, never below 0.
 *    Paid off (released) owes 0. Requested / hold / closed / rejected show no amount owed.
 *  - Arrears = arrears_balance of active loans (negative = paid ahead). Paid off = 0.
 *  - Date filter:
 *      loan_date    -> loans with a loan date (loan_request_date) in the range;
 *      payment_date -> loans that received a payment in the range.
 *    "Collected in period" = payments in the range (both bases).
 *  - Product filter is NOT applied to the product preview, so every product shows its own count.
 */
class LoanDetailReport
{
    public const STATUS_GROUPS = [
        'issued' => ['approved', 'released'],
        'approved' => ['approved'],
        'released' => ['released'],
        'requested' => ['requested'],
        'hold' => ['hold'],
        'closed' => ['closed', 'rejected'],
        'all' => [],
    ];

    /**
     * @param array{date_from?: ?string, date_to?: ?string, date_basis?: string, officer?: ?string, status?: string, product_ids?: list<int>} $filters
     * @return array<string, mixed>
     */
    public function build(array $filters, ?int $branchId): array
    {
        $from = $filters['date_from'] ?? null;
        $to = $filters['date_to'] ?? null;
        if ($from && $to && $from > $to) {
            [$from, $to] = [$to, $from];
        }
        $basis = ($filters['date_basis'] ?? 'loan_date') === 'payment_date' ? 'payment_date' : 'loan_date';
        $officer = trim((string) ($filters['officer'] ?? ''));
        $status = array_key_exists((string) ($filters['status'] ?? ''), self::STATUS_GROUPS) ? (string) $filters['status'] : 'issued';
        // 0 = loans saved without a product.
        $productIds = array_values(array_unique(array_filter(array_map('intval', $filters['product_ids'] ?? []), static fn (int $id): bool => $id >= 0)));

        // Loans matching every filter except the product (the product preview needs all products).
        $query = MicrofinanceLoanRequest::query()
            ->with(['route:id,name', 'center:id,name', 'group:id,name', 'branch:id,name', 'loanProduct:id,name'])
            ->orderByDesc('loan_request_date')
            ->orderByDesc('id');
        if ($branchId !== null) {
            $query->where('branch_id', $branchId);
        }
        if (self::STATUS_GROUPS[$status] !== []) {
            $query->whereIn('status', self::STATUS_GROUPS[$status]);
        }
        if ($officer !== '') {
            $query->where('field_officer', $officer);
        }
        if ($basis === 'loan_date') {
            if ($from) {
                $query->whereRaw('DATE(COALESCE(loan_request_date, created_at)) >= ?', [$from]);
            }
            if ($to) {
                $query->whereRaw('DATE(COALESCE(loan_request_date, created_at)) <= ?', [$to]);
            }
        } elseif ($from || $to) {
            $query->whereExists(function ($payments) use ($from, $to) {
                $payments->select(DB::raw(1))
                    ->from('mf_loan_collections')
                    ->whereColumn('mf_loan_collections.mf_loan_request_id', 'mf_loan_requests.id')
                    ->whereNull('mf_loan_collections.deleted_at')
                    ->where('mf_loan_collections.collected_amount', '>', 0);
                if ($from) {
                    $payments->whereDate('mf_loan_collections.collection_date', '>=', $from);
                }
                if ($to) {
                    $payments->whereDate('mf_loan_collections.collection_date', '<=', $to);
                }
            });
        }
        $loans = $query->get();

        $sums = $loans->isEmpty() ? collect() : DB::table('mf_loan_collections')
            ->whereIn('mf_loan_request_id', $loans->pluck('id'))
            ->whereNull('deleted_at')
            ->groupBy('mf_loan_request_id')
            ->selectRaw('mf_loan_request_id,
                SUM(collected_amount) AS collected,
                SUM(capital_amount) AS capital,
                SUM(interest_amount) AS interest,
                SUM(penalty_amount) AS penalty,
                SUM(CASE WHEN (? IS NULL OR DATE(collection_date) >= ?) AND (? IS NULL OR DATE(collection_date) <= ?) THEN collected_amount ELSE 0 END) AS collected_in_period,
                SUM(CASE WHEN (? IS NULL OR DATE(collection_date) >= ?) AND (? IS NULL OR DATE(collection_date) <= ?) THEN capital_amount ELSE 0 END) AS capital_in_period,
                SUM(CASE WHEN (? IS NULL OR DATE(collection_date) >= ?) AND (? IS NULL OR DATE(collection_date) <= ?) THEN interest_amount ELSE 0 END) AS interest_in_period,
                SUM(CASE WHEN (? IS NULL OR DATE(collection_date) >= ?) AND (? IS NULL OR DATE(collection_date) <= ?) THEN penalty_amount ELSE 0 END) AS penalty_in_period,
                COUNT(CASE WHEN collected_amount > 0 THEN 1 END) AS payments,
                MAX(CASE WHEN collected_amount > 0 THEN DATE(collection_date) END) AS last_paid', array_merge(...array_fill(0, 4, [$from, $from, $to, $to])))
            ->get()
            ->keyBy('mf_loan_request_id');

        $allRows = [];
        foreach ($loans as $loan) {
            $sum = $sums[$loan->id] ?? null;
            $collected = round((float) ($sum->collected ?? 0), 2);
            $refundable = round((float) ($loan->refundable_amount ?? 0), 2);
            $isActive = $loan->status === 'approved';
            $isPaidOff = $loan->status === 'released';
            $owed = $isActive ? round(max($refundable - $collected, 0), 2) : ($isPaidOff ? 0.0 : null);
            // Profit: contract interest = refundable - loan amount. Still to collect only for active loans.
            $loanAmount = round((float) ($loan->loan_amount ?? 0), 2);
            $interestCollected = round((float) ($sum->interest ?? 0), 2);
            $contractInterest = round(max($refundable - $loanAmount, 0), 2);

            $allRows[] = [
                'id' => (int) $loan->id,
                'loan_code' => (string) ($loan->loan_code ?: '#' . $loan->id),
                'customer_no' => (string) ($loan->customer_no ?? ''),
                'customer_name' => (string) ($loan->customer_name ?? ''),
                'contact_no' => (string) ($loan->contact_no ?? ''),
                'product_id' => $loan->mf_loan_product_id ? (int) $loan->mf_loan_product_id : null,
                'product' => (string) ($loan->loanProduct?->name ?? 'No product'),
                'loan_scope' => (string) ($loan->loan_scope ?? ''),
                'field_officer' => (string) ($loan->field_officer ?: 'Unassigned'),
                'branch' => (string) ($loan->branch?->name ?? ''),
                'route' => (string) ($loan->route?->name ?? ''),
                'center' => (string) ($loan->center?->name ?? ''),
                'group' => (string) ($loan->group?->name ?? ''),
                'status' => (string) $loan->status,
                'loan_date' => $this->dateOnly($loan->loan_request_date ?? $loan->created_at),
                'end_date' => $this->dateOnly($loan->loan_end_date),
                'next_due_date' => $isActive ? $this->dateOnly($loan->due_date) : null,
                'refund_option' => (string) ($loan->refund_option ?? ''),
                'interest_type' => (string) ($loan->interest_type ?? ''),
                'interest_rate' => round((float) ($loan->interest_rate ?? 0), 2),
                'terms_count' => (int) ($loan->terms_count ?? 0),
                'loan_amount' => round((float) ($loan->loan_amount ?? 0), 2),
                'net_disbursed' => round((float) ($loan->net_disbursed_amount ?? 0), 2),
                'charges' => round((float) ($loan->document_charges ?? 0) + (float) ($loan->extra_document_charges ?? 0) + (float) ($loan->stamp_charges ?? 0) + (float) ($loan->insurance_charges ?? 0), 2),
                'refundable' => $refundable,
                'installment_amount' => round((float) ($loan->installment_amount ?? 0), 2),
                'collected' => $collected,
                'capital_collected' => round((float) ($sum->capital ?? 0), 2),
                'interest_collected' => $interestCollected,
                'penalty_collected' => round((float) ($sum->penalty ?? 0), 2),
                'collected_in_period' => round((float) ($sum->collected_in_period ?? 0), 2),
                'capital_in_period' => round((float) ($sum->capital_in_period ?? 0), 2),
                'interest_in_period' => round((float) ($sum->interest_in_period ?? 0), 2),
                'penalty_in_period' => round((float) ($sum->penalty_in_period ?? 0), 2),
                'contract_interest' => $contractInterest,
                'interest_to_collect' => $isActive ? round(max($contractInterest - $interestCollected, 0), 2) : 0.0,
                'payments' => (int) ($sum->payments ?? 0),
                'last_paid_date' => $sum->last_paid ?? null,
                'owed' => $owed,
                'arrears' => $isActive ? round((float) ($loan->arrears_balance ?? 0), 2) : 0.0,
            ];
        }

        // Product preview: every product (active or not) with its loans under the current filters.
        $products = MicrofinanceLoanProduct::query()
            ->orderBy('name')
            ->get(['id', 'name', 'interest_rate', 'interest_type', 'refund_option', 'terms_count', 'min_loan_amount', 'max_loan_amount', 'is_active'])
            ->map(function (MicrofinanceLoanProduct $product) use ($allRows) {
                $rows = array_filter($allRows, static fn (array $row): bool => $row['product_id'] === (int) $product->id);

                return $this->productCard((int) $product->id, (string) $product->name, $rows) + [
                    'interest_rate' => round((float) ($product->interest_rate ?? 0), 2),
                    'interest_type' => (string) ($product->interest_type ?? ''),
                    'refund_option' => (string) ($product->refund_option ?? ''),
                    'terms_count' => (int) ($product->terms_count ?? 0),
                    'min_loan_amount' => round((float) ($product->min_loan_amount ?? 0), 2),
                    'max_loan_amount' => round((float) ($product->max_loan_amount ?? 0), 2),
                    'is_active' => (bool) $product->is_active,
                ];
            })
            ->values()
            ->all();
        $noProduct = array_filter($allRows, static fn (array $row): bool => $row['product_id'] === null);
        if ($noProduct !== []) {
            // id 0 = older loans without a product.
            $products[] = $this->productCard(0, 'No product', $noProduct) + [
                'interest_rate' => 0.0, 'interest_type' => '', 'refund_option' => '', 'terms_count' => 0,
                'min_loan_amount' => 0.0, 'max_loan_amount' => 0.0, 'is_active' => true,
            ];
        }

        $rows = $productIds === []
            ? $allRows
            : array_values(array_filter($allRows, static fn (array $row): bool => in_array((int) ($row['product_id'] ?? 0), $productIds, true)));

        // Officer list from the branch (not limited by the other filters, so the choice never disappears).
        $officerQuery = MicrofinanceLoanRequest::query()->whereNotNull('field_officer')->where('field_officer', '<>', '');
        if ($branchId !== null) {
            $officerQuery->where('branch_id', $branchId);
        }
        $officers = $officerQuery->distinct()->orderBy('field_officer')->pluck('field_officer')->values()->all();

        return [
            'filters' => [
                'date_from' => $from,
                'date_to' => $to,
                'date_basis' => $basis,
                'officer' => $officer,
                'status' => $status,
                'product_ids' => $productIds,
            ],
            'products' => $products,
            'officers' => $officers,
            'rows' => $rows,
            'days' => $this->dailyCollections($loans->pluck('mf_loan_product_id', 'id')->all(), $from, $to),
            'summary' => $this->summary($rows),
        ];
    }

    /** @param array<int, array<string, mixed>> $rows */
    private function productCard(int $id, string $name, array $rows): array
    {
        return [
            'id' => $id,
            'name' => $name,
            'loans' => count($rows),
            'active_loans' => count(array_filter($rows, static fn (array $row): bool => $row['status'] === 'approved')),
            'loan_amount' => round(array_sum(array_column($rows, 'loan_amount')), 2),
            'collected' => round(array_sum(array_column($rows, 'collected')), 2),
            'owed' => round(array_sum(array_map(static fn (array $row): float => (float) ($row['owed'] ?? 0), $rows)), 2),
        ];
    }

    /** @param list<array<string, mixed>> $rows */
    private function summary(array $rows): array
    {
        $sum = static fn (string $key): float => round(array_sum(array_map(static fn (array $row): float => (float) ($row[$key] ?? 0), $rows)), 2);
        $active = array_values(array_filter($rows, static fn (array $row): bool => $row['status'] === 'approved'));

        return [
            'loans' => count($rows),
            'active_loans' => count($active),
            'paid_off_loans' => count(array_filter($rows, static fn (array $row): bool => $row['status'] === 'released')),
            'loan_amount' => $sum('loan_amount'),
            'net_disbursed' => $sum('net_disbursed'),
            'charges' => $sum('charges'),
            'refundable' => $sum('refundable'),
            'collected' => $sum('collected'),
            'capital_collected' => $sum('capital_collected'),
            'interest_collected' => $sum('interest_collected'),
            'penalty_collected' => $sum('penalty_collected'),
            'collected_in_period' => $sum('collected_in_period'),
            'capital_in_period' => $sum('capital_in_period'),
            'interest_in_period' => $sum('interest_in_period'),
            'penalty_in_period' => $sum('penalty_in_period'),
            'contract_interest' => $sum('contract_interest'),
            'interest_to_collect' => $sum('interest_to_collect'),
            'owed' => $sum('owed'),
            // Only money customers are behind on (paid-ahead credit is not taken off).
            'arrears' => round(array_sum(array_map(static fn (array $row): float => max((float) $row['arrears'], 0), $active)), 2),
        ];
    }

    /**
     * Money collected per day and product inside the chosen dates (for the daily profit chart).
     * Only when both dates are set and the range is at most 400 days. Cancelled payments are left out.
     *
     * @param array<int, int|null> $productByLoan loan id => product id
     * @return list<array{date: string, product_id: int, collected: float, capital: float, interest: float, penalty: float, payments: int}>
     */
    private function dailyCollections(array $productByLoan, ?string $from, ?string $to): array
    {
        if (!$from || !$to || $productByLoan === [] || (strtotime($to) - strtotime($from)) / 86400 > 400) {
            return [];
        }

        $days = [];
        foreach (array_chunk(array_keys($productByLoan), 1000) as $loanIds) {
            $list = DB::table('mf_loan_collections')
                ->whereIn('mf_loan_request_id', $loanIds)
                ->whereNull('deleted_at')
                ->whereDate('collection_date', '>=', $from)
                ->whereDate('collection_date', '<=', $to)
                ->groupBy('mf_loan_request_id', DB::raw('DATE(collection_date)'))
                ->selectRaw('mf_loan_request_id, DATE(collection_date) AS day, SUM(collected_amount) AS collected, SUM(capital_amount) AS capital,
                    SUM(interest_amount) AS interest, SUM(penalty_amount) AS penalty, COUNT(CASE WHEN collected_amount > 0 THEN 1 END) AS payments')
                ->get();
            foreach ($list as $item) {
                $productId = (int) ($productByLoan[$item->mf_loan_request_id] ?? 0);
                $key = $item->day . '|' . $productId;
                $days[$key] ??= ['date' => (string) $item->day, 'product_id' => $productId, 'collected' => 0.0, 'capital' => 0.0, 'interest' => 0.0, 'penalty' => 0.0, 'payments' => 0];
                $days[$key]['collected'] += (float) $item->collected;
                $days[$key]['capital'] += (float) $item->capital;
                $days[$key]['interest'] += (float) $item->interest;
                $days[$key]['penalty'] += (float) $item->penalty;
                $days[$key]['payments'] += (int) $item->payments;
            }
        }
        ksort($days);

        return array_values(array_map(static function (array $day): array {
            foreach (['collected', 'capital', 'interest', 'penalty'] as $field) {
                $day[$field] = round($day[$field], 2);
            }

            return $day;
        }, $days));
    }

    private function dateOnly(mixed $value): ?string
    {
        if ($value instanceof \DateTimeInterface) {
            return $value->format('Y-m-d');
        }
        $text = trim((string) ($value ?? ''));

        return $text === '' ? null : substr($text, 0, 10);
    }
}
