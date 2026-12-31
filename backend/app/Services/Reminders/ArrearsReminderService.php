<?php

namespace App\Services\Reminders;

use App\Models\ArrearsReminder;
use App\Models\Company;
use App\Models\CompanyDocumentTemplate;
use App\Models\Finance;
use App\Models\MicrofinanceLoanRequest;
use App\Models\Mortgage;
use App\Services\Arrears\ArrearsChecker;
use App\Services\Documents\DocumentTemplateAnalyzer;
use App\Services\Documents\DocumentTemplateTypes;
use App\Services\Documents\DocxPdfConverter;
use App\Services\Documents\DocxTemplateFiller;
use App\Services\SmsGatewayService;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Company Settings → Arrears reminders.
 *
 * Finds active loans in arrears (stored arrears, the same value the loan screens show),
 * then staff send an SMS (when the SMS gateway is set up) or print letters
 * (when a reminder / arrears letter template is uploaded for the branch).
 *
 * Nothing here changes a loan. Every SMS and letter is written to arrears_reminders.
 * Customer data stays on our server: SMS goes only to the configured gateway,
 * letters are filled locally (no AI – the template was analysed once on upload, labels only).
 */
class ArrearsReminderService
{
    public const MODULES = ['microfinance', 'finance', 'speed_draft', 'mortgage'];

    public const SMS_LOG_MODULE = 'Arrears Reminder';

    public const DEFAULT_SMS_TEMPLATE = 'Dear {{customer_name}}, your loan {{loan_ref}} has arrears of LKR {{arrears_amount}} ({{installments_late}} installments). Please pay by {{pay_by_date}}. {{company_name}} {{company_phone}}';

    /** SMS placeholders staff can use (shown in the settings screen). */
    public const SMS_PLACEHOLDERS = [
        'customer_name', 'loan_ref', 'arrears_amount', 'installments_late', 'installment_amount',
        'outstanding_amount', 'next_due_date', 'pay_by_date', 'company_name', 'company_phone',
    ];

    /** Letter template type per module: "reminder" = first letter, "final" = final demand / legal letter. */
    public const LETTER_TYPES = [
        'microfinance' => ['reminder' => 'mf_reminder_letter', 'final' => 'mf_arrears_letter'],
        'finance' => ['reminder' => 'finance_reminder_letter', 'final' => 'finance_termination_notice'],
        'speed_draft' => ['reminder' => 'speed_draft_reminder_letter', 'final' => 'finance_termination_notice'],
        'mortgage' => ['reminder' => 'mortgage_reminder', 'final' => 'mortgage_legal_letter'],
    ];

    public const MAX_SMS_PER_REQUEST = 100;

    public const MAX_LETTERS_PER_PRINT = 100;

    private const SETTINGS_KEY = 'arrears_reminder_settings';

    /** @var array<int, Company|null> companies already read in this request */
    private array $companies = [];

    public function __construct(
        private readonly SmsGatewayService $sms,
        private readonly DocxTemplateFiller $filler,
        private readonly DocumentTemplateAnalyzer $analyzer,
        private readonly DocxPdfConverter $converter,
    ) {
    }

    // ---------------------------------------------------------------- settings

    /** @return array{min_installments_late: float, min_arrears_amount: float, resend_after_days: int, pay_within_days: int, sms_template: string} */
    public function settings(): array
    {
        $raw = Schema::hasTable('system_settings')
            ? DB::table('system_settings')->where('key', self::SETTINGS_KEY)->value('value')
            : null;
        $saved = is_string($raw) ? (json_decode($raw, true) ?: []) : [];

        return [
            'min_installments_late' => round(max((float) ($saved['min_installments_late'] ?? 3), 0), 2),
            'min_arrears_amount' => round(max((float) ($saved['min_arrears_amount'] ?? 0), 0), 2),
            'resend_after_days' => max((int) ($saved['resend_after_days'] ?? 7), 0),
            'pay_within_days' => max((int) ($saved['pay_within_days'] ?? 7), 0),
            'sms_template' => trim((string) ($saved['sms_template'] ?? '')) ?: self::DEFAULT_SMS_TEMPLATE,
        ];
    }

    /** @param array<string, mixed> $values */
    public function saveSettings(array $values): array
    {
        $settings = array_merge($this->settings(), array_intersect_key($values, $this->settings()));
        $settings['sms_template'] = trim((string) $settings['sms_template']) ?: self::DEFAULT_SMS_TEMPLATE;

        DB::table('system_settings')->updateOrInsert(
            ['key' => self::SETTINGS_KEY],
            ['value' => json_encode($settings, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), 'updated_at' => now(), 'created_at' => now()]
        );

        return $this->settings();
    }

    /**
     * What can be used right now: SMS gateway on/off, and the letter templates of the branch.
     *
     * @return array<string, mixed>
     */
    public function status(?int $branchId): array
    {
        $config = $this->sms->getConfig();
        $templateBranch = $branchId ?? (int) (Company::query()->orderBy('id')->value('id') ?? 0);

        $letters = [];
        foreach (self::LETTER_TYPES as $module => $kinds) {
            foreach ($kinds as $kind => $type) {
                $template = $templateBranch > 0 ? CompanyDocumentTemplate::activeFor($templateBranch, $type) : null;
                $letters[$module][$kind] = [
                    'type' => $type,
                    'label' => DocumentTemplateTypes::label($type),
                    'uploaded' => $template !== null,
                    'template_type' => $template?->template_type,
                    'template_label' => $template ? DocumentTemplateTypes::label((string) $template->template_type) : null,
                    'file_name' => $template?->original_name,
                    'analysis_status' => $template?->analysis_status,
                    'analysis_message' => $template?->analysis_message,
                ];
            }
        }

        return [
            'sms' => [
                'enabled' => (bool) ($config['enabled'] ?? false),
                'provider' => (string) (($config['provider_name'] ?? '') ?: ($config['provider_code'] ?? '')),
            ],
            'letters' => $letters,
            'template_branch_id' => $templateBranch ?: null,
            'today' => ArrearsChecker::businessToday()->toDateString(),
        ];
    }

    // ---------------------------------------------------------------- preview

    /**
     * Active loans in arrears that meet the minimums.
     *
     * @param array{min_installments_late?: ?float, min_arrears_amount?: ?float, search?: ?string} $filters
     * @return array{rows: list<array<string, mixed>>, summary: array<string, mixed>, settings: array<string, mixed>}
     */
    public function candidates(string $module, ?int $branchId, array $filters = []): array
    {
        $settings = $this->settings();
        $minInstallments = isset($filters['min_installments_late']) ? max((float) $filters['min_installments_late'], 0) : $settings['min_installments_late'];
        $minAmount = isset($filters['min_arrears_amount']) ? max((float) $filters['min_arrears_amount'], 0) : $settings['min_arrears_amount'];
        $search = mb_strtolower(trim((string) ($filters['search'] ?? '')));

        $rows = array_values(array_filter(
            $this->loadLoans($module, $branchId),
            function (array $row) use ($minInstallments, $minAmount, $search): bool {
                if (!$this->qualifies($row, $minInstallments, $minAmount)) {
                    return false;
                }
                if ($search === '') {
                    return true;
                }

                return str_contains(mb_strtolower(implode(' ', [$row['reference'], $row['customer_name'], $row['customer_code'], $row['phone'], $row['officer'], $row['product']])), $search);
            }
        ));

        usort($rows, static fn (array $a, array $b): int => [$b['installments_late'], $b['arrears']] <=> [$a['installments_late'], $a['arrears']]);
        $rows = $this->withReminderHistory($module, $rows, $settings['resend_after_days']);

        return [
            'rows' => $rows,
            'summary' => [
                'loans' => count($rows),
                'arrears' => round(array_sum(array_column($rows, 'arrears')), 2),
                'with_phone' => count(array_filter($rows, static fn (array $row): bool => $row['phone_ok'])),
                'sms_due' => count(array_filter($rows, static fn (array $row): bool => $row['phone_ok'] && $row['sms_wait_until'] === null)),
            ],
            'filters' => ['min_installments_late' => $minInstallments, 'min_arrears_amount' => $minAmount],
        ];
    }

    // ---------------------------------------------------------------- SMS

    /**
     * Sends one arrears SMS per picked loan. Each loan is read again first:
     * no SMS when it is no longer in arrears, has no phone, or got an SMS in the last N days.
     *
     * @param list<int> $loanIds
     * @return array{results: list<array<string, mixed>>, sent: int, failed: int, skipped: int}
     */
    public function sendSms(string $module, array $loanIds, ?int $branchId, ?int $userId, float $minInstallments, float $minAmount): array
    {
        $config = $this->sms->getConfig();
        if (!($config['enabled'] ?? false)) {
            throw new RuntimeException('The SMS gateway is not set up. Turn it on in Company Settings → SMS gateway first.');
        }

        $settings = $this->settings();
        $loans = [];
        foreach ($this->loadLoans($module, $branchId, $loanIds) as $row) {
            $loans[$row['id']] = $row;
        }
        $history = $this->lastReminders($module, array_keys($loans), 'sms', 'sent');
        $waitFrom = ArrearsChecker::businessToday()->subDays(max($settings['resend_after_days'] - 1, 0));

        $results = [];
        $counts = ['sent' => 0, 'failed' => 0, 'skipped' => 0];
        foreach (array_values(array_unique($loanIds)) as $loanId) {
            $row = $loans[$loanId] ?? null;
            $skip = null;
            if ($row === null) {
                $skip = 'Not found, or no longer an active loan in arrears.';
            } elseif (!$this->qualifies($row, $minInstallments, $minAmount)) {
                $skip = 'No longer meets the arrears minimum (now ' . number_format($row['arrears'], 2) . ').';
            } elseif (!$row['phone_ok']) {
                $skip = 'No valid phone number.';
            } elseif ($settings['resend_after_days'] > 0 && isset($history[$loanId]) && Carbon::parse($history[$loanId])->startOfDay()->gte($waitFrom)) {
                $skip = 'SMS already sent on ' . Carbon::parse($history[$loanId])->toDateString() . ' (wait ' . $settings['resend_after_days'] . ' days).';
            }

            if ($skip !== null) {
                $counts['skipped']++;
                $results[] = ['id' => $loanId, 'reference' => $row['reference'] ?? '#' . $loanId, 'result' => 'skipped', 'message' => $skip];
                continue;
            }

            $message = $this->smsText($settings['sms_template'], $row, $settings['pay_within_days']);
            $sent = $this->sms->send($row['phone'], $message, [
                'module' => self::SMS_LOG_MODULE,
                'reference' => $row['reference'],
                'branch_id' => $row['branch_id'],
                'user_id' => $userId,
                'customer_name' => $row['customer_name'],
            ]);
            $ok = (bool) ($sent['ok'] ?? false);
            $this->record($module, $row, 'sms', $ok ? 'sent' : 'failed', $userId, [
                'phone' => $row['phone'],
                'message' => $message,
                'error' => $ok ? null : mb_substr((string) ($sent['message'] ?? 'Failed'), 0, 500),
            ]);
            $counts[$ok ? 'sent' : 'failed']++;
            $results[] = [
                'id' => $loanId,
                'reference' => $row['reference'],
                'result' => $ok ? 'sent' : 'failed',
                'message' => $ok ? 'Sent to ' . $row['phone'] : (string) ($sent['message'] ?? 'Failed'),
            ];
        }

        return ['results' => $results] + $counts;
    }

    // ---------------------------------------------------------------- letters

    /**
     * One PDF with a letter per picked loan (each on a new page), filled from the
     * branch's uploaded template. All loans must be in one branch (one template).
     *
     * @param list<int> $loanIds
     * @return array{path: string, name: string, count: int, filled: int, template: string}
     */
    public function printLetters(string $module, string $kind, array $loanIds, ?int $branchId, ?int $userId): array
    {
        $type = self::LETTER_TYPES[$module][$kind] ?? null;
        if ($type === null) {
            throw new RuntimeException('Unknown letter type.');
        }

        $rows = $this->loadLoans($module, $branchId, $loanIds);
        if ($rows === []) {
            throw new RuntimeException('None of the picked loans is an active loan in arrears any more.');
        }
        $branches = array_values(array_unique(array_column($rows, 'branch_id')));
        if (count($branches) > 1) {
            throw new RuntimeException('The picked loans are in ' . count($branches) . ' branches. Choose one branch and print again (each branch has its own letter template).');
        }
        $branch = (int) $branches[0];

        $template = CompanyDocumentTemplate::activeFor($branch, $type);
        if (!$template) {
            throw new RuntimeException('No "' . DocumentTemplateTypes::label($type) . '" template for this branch. Upload one in Company Settings → Document templates.');
        }
        $template = $this->analyzer->ensureReady($template);

        $settings = $this->settings();
        $fillLists = [];
        foreach ($rows as $row) {
            $fillLists[] = $this->analyzer->fillsFor($template, $this->letterValues($row, $settings['pay_within_days']));
        }

        $workDir = storage_path('app/tmp/reminder-letters');
        if (!is_dir($workDir)) {
            mkdir($workDir, 0775, true);
        }
        $baseName = 'arrears_letters_' . $module . '_' . ArrearsChecker::businessToday()->format('Ymd');
        $docxPath = $workDir . DIRECTORY_SEPARATOR . $baseName . '_' . Str::random(8) . '.docx';

        try {
            $filled = $this->filler->fillManyAt($this->analyzer->templatePath($template), $fillLists, $docxPath);
        } catch (RuntimeException $e) {
            @unlink($docxPath);
            throw $e;
        }

        $pdfPath = $this->converter->convert($docxPath);
        @unlink($docxPath);
        if ($pdfPath === null) {
            throw new RuntimeException('The letters PDF could not be created on the server. Microsoft Word (or LibreOffice) must be installed on the server. Details are in the backend log.');
        }

        foreach ($rows as $row) {
            $this->record($module, $row, 'letter', 'printed', $userId, ['letter_type' => (string) $template->template_type]);
        }

        return [
            'path' => $pdfPath,
            'name' => $baseName . '.pdf',
            'count' => count($rows),
            'filled' => $filled,
            'template' => DocumentTemplateTypes::label((string) $template->template_type),
        ];
    }

    /**
     * Real values for a letter (never sent to AI).
     *
     * @param array<string, mixed> $row
     * @return array<string, string>
     */
    public function letterValues(array $row, int $payWithinDays): array
    {
        $today = ArrearsChecker::businessToday();
        $branchId = (int) ($row['branch_id'] ?? 0);
        if ($branchId > 0 && !array_key_exists($branchId, $this->companies)) {
            $this->companies[$branchId] = Company::query()->find($branchId);
        }
        $company = $branchId > 0 ? $this->companies[$branchId] : null;
        $money = static fn (?float $value): string => $value === null ? '' : number_format($value, 2);

        return [
            'customer_name' => (string) $row['customer_name'],
            'customer_address' => (string) $row['address'],
            'customer_phone' => (string) $row['phone'],
            'customer_nic' => (string) $row['nic'],
            'customer_code' => (string) $row['customer_code'],
            'loan_ref' => (string) $row['reference'],
            'product_name' => (string) $row['product'],
            'loan_date' => (string) ($row['loan_date'] ?? ''),
            'loan_amount' => $money($row['loan_amount']),
            'installment_amount' => $money($row['installment_amount']),
            'arrears_amount' => $money($row['arrears']),
            'installments_late' => $this->count((float) $row['installments_late']),
            'outstanding_amount' => $money($row['outstanding']),
            'last_payment_date' => (string) ($row['last_payment_date'] ?? ''),
            'next_due_date' => (string) ($row['next_due_date'] ?? ''),
            'pay_by_date' => $today->copy()->addDays($payWithinDays)->toDateString(),
            'letter_date' => $today->toDateString(),
            'field_officer' => (string) $row['officer'],
            'company_name' => (string) ($company?->name ?? ''),
            'company_address' => (string) ($company?->address ?? ''),
            'company_phone' => (string) ($company?->phone ?? ''),
        ];
    }

    /** @param array<string, mixed> $row */
    public function smsText(string $template, array $row, ?int $payWithinDays = null): string
    {
        $values = $this->letterValues($row, $payWithinDays ?? $this->settings()['pay_within_days']);
        $message = $template;
        foreach (self::SMS_PLACEHOLDERS as $key) {
            $message = str_replace('{{' . $key . '}}', $values[$key] ?? '', $message);
        }

        return trim(preg_replace('/[ \t]+/', ' ', $message) ?? $message);
    }

    // ---------------------------------------------------------------- loans

    /**
     * Active loans with positive stored arrears, as plain rows (same shape for every module).
     *
     * @param list<int> $ids only these loans (empty = all)
     * @return list<array<string, mixed>>
     */
    private function loadLoans(string $module, ?int $branchId, array $ids = []): array
    {
        if (!in_array($module, self::MODULES, true)) {
            throw new RuntimeException('Unknown module.');
        }
        $ids = array_values(array_unique(array_map('intval', $ids)));
        $branchNames = Company::query()->pluck('name', 'id')->all();

        return match ($module) {
            'microfinance' => $this->loadMicrofinance($branchId, $ids, $branchNames),
            'finance', 'speed_draft' => $this->loadFinance($module === 'speed_draft', $branchId, $ids, $branchNames),
            'mortgage' => $this->loadMortgage($branchId, $ids, $branchNames),
        };
    }

    private function loadMicrofinance(?int $branchId, array $ids, array $branchNames): array
    {
        $loans = MicrofinanceLoanRequest::query()
            ->with('loanProduct:id,name')
            ->where('status', 'approved')
            ->where('arrears_balance', '>', 0)
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->when($ids !== [], fn ($q) => $q->whereIn('id', $ids))
            ->get();
        if ($loans->isEmpty()) {
            return [];
        }

        $sums = DB::table('mf_loan_collections')
            ->whereIn('mf_loan_request_id', $loans->pluck('id'))
            ->whereNull('deleted_at')
            ->groupBy('mf_loan_request_id')
            ->selectRaw('mf_loan_request_id, SUM(collected_amount) AS collected, MAX(CASE WHEN collected_amount > 0 THEN DATE(collection_date) END) AS last_paid')
            ->get()
            ->keyBy('mf_loan_request_id');

        return $loans->map(function (MicrofinanceLoanRequest $loan) use ($sums, $branchNames): array {
            $sum = $sums[$loan->id] ?? null;
            // Customer owes = refundable - everything collected (business rule).
            $outstanding = round(max((float) $loan->refundable_amount - (float) ($sum->collected ?? 0), 0), 2);

            return $this->row([
                'id' => (int) $loan->id,
                'reference' => (string) ($loan->loan_code ?: '#' . $loan->id),
                'customer_name' => (string) $loan->customer_name,
                'customer_code' => (string) $loan->customer_no,
                'phone' => (string) $loan->contact_no,
                'address' => (string) $loan->address,
                'nic' => (string) $loan->nic,
                'product' => (string) ($loan->loanProduct?->name ?? ''),
                'officer' => (string) $loan->field_officer,
                'branch_id' => (int) $loan->branch_id,
                'branch' => (string) ($branchNames[$loan->branch_id] ?? ''),
                'loan_date' => $this->dateOnly($loan->loan_request_date ?? $loan->created_at),
                'loan_amount' => (float) $loan->loan_amount,
                'installment_amount' => (float) $loan->installment_amount,
                'arrears' => (float) $loan->arrears_balance,
                'outstanding' => $outstanding,
                'next_due_date' => $this->dateOnly($loan->due_date),
                'last_payment_date' => $sum->last_paid ?? null,
            ]);
        })->values()->all();
    }

    private function loadFinance(bool $speedDraft, ?int $branchId, array $ids, array $branchNames): array
    {
        $loans = Finance::query()
            ->with('customer:id,customer_code,first_name,last_name,phone,nic_passport,current_address,permanent_address')
            ->where('product_type', $speedDraft ? 'like' : 'not like', '%draft%')
            ->where('status', 'active')
            ->where('arrears', '>', 0)
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->when($ids !== [], fn ($q) => $q->whereIn('id', $ids))
            ->get();
        if ($loans->isEmpty()) {
            return [];
        }

        $lastPaid = DB::table('finance_collections')
            ->whereIn('finance_id', $loans->pluck('id'))
            ->whereNull('deleted_at')
            ->where('payment_amount', '>', 0)
            ->groupBy('finance_id')
            ->selectRaw('finance_id, MAX(DATE(payment_date)) AS last_paid')
            ->pluck('last_paid', 'finance_id');

        return $loans->map(function (Finance $finance) use ($lastPaid, $branchNames): array {
            $customer = $finance->customer;

            return $this->row([
                'id' => (int) $finance->id,
                'reference' => 'FIN-' . str_pad((string) $finance->id, 6, '0', STR_PAD_LEFT),
                'customer_name' => trim(($customer?->first_name ?? '') . ' ' . ($customer?->last_name ?? '')),
                'customer_code' => (string) ($customer?->customer_code ?? ''),
                'phone' => (string) ($customer?->phone ?? ''),
                'address' => (string) (($customer?->current_address ?: $customer?->permanent_address) ?? ''),
                'nic' => (string) ($customer?->nic_passport ?? ''),
                'product' => (string) $finance->product_type,
                'officer' => '',
                'branch_id' => (int) $finance->branch_id,
                'branch' => (string) ($branchNames[$finance->branch_id] ?? ''),
                'loan_date' => $this->dateOnly($finance->start_date ?? $finance->created_at),
                'loan_amount' => (float) ($finance->financed_amount ?: $finance->amount),
                'installment_amount' => (float) $finance->installment_amount,
                'arrears' => (float) $finance->arrears,
                // balance_amount is already net of payments.
                'outstanding' => round(max((float) $finance->balance_amount, 0), 2),
                'next_due_date' => $this->dateOnly($finance->due_date),
                'last_payment_date' => $lastPaid[$finance->id] ?? null,
            ]);
        })->values()->all();
    }

    private function loadMortgage(?int $branchId, array $ids, array $branchNames): array
    {
        $loans = Mortgage::query()
            ->with('customer:id,customer_code,first_name,last_name,phone,nic_passport,current_address,permanent_address')
            ->whereIn('status', ['approved', 'active', 'released'])
            ->where('arrears_amount', '>', 0)
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->when($ids !== [], fn ($q) => $q->whereIn('id', $ids))
            ->get();
        if ($loans->isEmpty()) {
            return [];
        }

        $lastPaid = DB::table('mortgage_payments')
            ->whereIn('mortgage_id', $loans->pluck('id'))
            ->where('amount', '>', 0)
            ->groupBy('mortgage_id')
            ->selectRaw('mortgage_id, MAX(DATE(paid_date)) AS last_paid')
            ->pluck('last_paid', 'mortgage_id');

        return $loans->map(function (Mortgage $mortgage) use ($lastPaid, $branchNames): array {
            $customer = $mortgage->customer;

            return $this->row([
                'id' => (int) $mortgage->id,
                'reference' => 'MORT-' . $mortgage->id,
                'customer_name' => trim(($customer?->first_name ?? '') . ' ' . ($customer?->last_name ?? '')),
                'customer_code' => (string) ($customer?->customer_code ?? ''),
                'phone' => (string) ($customer?->phone ?? ''),
                'address' => (string) (($customer?->current_address ?: $customer?->permanent_address) ?? ''),
                'nic' => (string) ($customer?->nic_passport ?? ''),
                'product' => (string) $mortgage->mortgage_type,
                'officer' => (string) ($mortgage->responsible_manager_name ?? ''),
                'branch_id' => (int) $mortgage->branch_id,
                'branch' => (string) ($branchNames[$mortgage->branch_id] ?? ''),
                'loan_date' => $this->dateOnly($mortgage->start_date ?? $mortgage->approved_at ?? $mortgage->created_at),
                'loan_amount' => (float) ($mortgage->approved_amount ?: $mortgage->requested_amount),
                'installment_amount' => (float) $mortgage->installment_amount,
                'arrears' => (float) $mortgage->arrears_amount,
                'outstanding' => null,
                'next_due_date' => $this->dateOnly($mortgage->due_date),
                'last_payment_date' => $lastPaid[$mortgage->id] ?? null,
            ]);
        })->values()->all();
    }

    /** Adds the worked-out fields every module shares. */
    private function row(array $row): array
    {
        $row['arrears'] = round($row['arrears'], 2);
        $row['loan_amount'] = round($row['loan_amount'], 2);
        $row['installment_amount'] = round($row['installment_amount'], 2);
        $row['installments_late'] = $row['installment_amount'] > 0 ? round($row['arrears'] / $row['installment_amount'], 2) : 0.0;
        $row['phone'] = trim($row['phone']);
        $digits = preg_replace('/\D+/', '', $row['phone']) ?? '';
        $row['phone_ok'] = strlen($digits) >= 9 && strlen($digits) <= 12;

        return $row;
    }

    private function qualifies(array $row, float $minInstallments, float $minAmount): bool
    {
        return $row['arrears'] > 0
            && $row['arrears'] >= $minAmount
            && ($minInstallments <= 0 || $row['installments_late'] >= $minInstallments);
    }

    // ---------------------------------------------------------------- history

    /** @param list<array<string, mixed>> $rows */
    private function withReminderHistory(string $module, array $rows, int $resendAfterDays): array
    {
        $ids = array_column($rows, 'id');
        $lastSms = $this->lastReminders($module, $ids, 'sms', 'sent');
        $lastLetter = $this->lastReminders($module, $ids, 'letter', 'printed');
        $today = ArrearsChecker::businessToday();

        foreach ($rows as &$row) {
            $sms = $lastSms[$row['id']] ?? null;
            $row['last_sms_at'] = $sms;
            $row['last_letter_at'] = $lastLetter[$row['id']] ?? null;
            $waitUntil = ($sms && $resendAfterDays > 0) ? Carbon::parse($sms)->startOfDay()->addDays($resendAfterDays) : null;
            $row['sms_wait_until'] = ($waitUntil && $waitUntil->gt($today)) ? $waitUntil->toDateString() : null;
        }
        unset($row);

        return $rows;
    }

    /**
     * Latest reminder time per loan (business-date, Y-m-d H:i:s).
     *
     * @param list<int> $loanIds
     * @return array<int, string>
     */
    private function lastReminders(string $module, array $loanIds, string $channel, string $status): array
    {
        if ($loanIds === [] || !Schema::hasTable('arrears_reminders')) {
            return [];
        }

        $timezone = (string) config('app.business_timezone', 'Asia/Colombo');

        return ArrearsReminder::query()
            ->where('module', $module)
            ->where('channel', $channel)
            ->where('status', $status)
            ->whereIn('loan_id', $loanIds)
            ->groupBy('loan_id')
            ->selectRaw('loan_id, MAX(created_at) AS last_at')
            ->pluck('last_at', 'loan_id')
            ->map(static fn ($value): string => Carbon::parse((string) $value, 'UTC')->setTimezone($timezone)->format('Y-m-d H:i:s'))
            ->all();
    }

    private function record(string $module, array $row, string $channel, string $status, ?int $userId, array $extra = []): void
    {
        ArrearsReminder::query()->create([
            'module' => $module,
            'loan_id' => $row['id'],
            'reference' => mb_substr((string) $row['reference'], 0, 60),
            'branch_id' => $row['branch_id'] ?: null,
            'channel' => $channel,
            'letter_type' => $extra['letter_type'] ?? null,
            'status' => $status,
            'phone' => isset($extra['phone']) ? mb_substr((string) $extra['phone'], 0, 30) : null,
            'message' => $extra['message'] ?? null,
            'error' => $extra['error'] ?? null,
            'arrears_amount' => $row['arrears'],
            'installments_late' => $row['installments_late'],
            'user_id' => $userId,
        ]);
    }

    private function count(float $value): string
    {
        return abs($value - round($value)) < 0.005 ? (string) (int) round($value) : number_format($value, 1);
    }

    private function dateOnly(mixed $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }
        try {
            return Carbon::parse($value instanceof \DateTimeInterface ? $value->format('Y-m-d H:i:s') : (string) $value)->toDateString();
        } catch (\Throwable) {
            return null;
        }
    }
}
