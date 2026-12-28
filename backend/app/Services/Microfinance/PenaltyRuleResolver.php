<?php

namespace App\Services\Microfinance;

use App\Models\LoanPenaltyRule;

/**
 * One place that decides which penalty rule a microfinance loan uses.
 * Used by the loan list (penalty preview) and by saving a payment (penalty charged),
 * so the screen always shows what will really be charged.
 *
 * Rules:
 *  - penalty_scheme "rule_<id>": the active microfinance rule with that id.
 *  - any other scheme (e.g. "daily_percentage"): the first active microfinance rule of that type.
 *  - the loan's rule is missing or switched off: the microfinance rule chosen in
 *    Company Settings -> Penalty settings (the first active microfinance rule in that list).
 *  - no active microfinance rule at all: no penalty (rate 0). The loan's own penalty_rate is NOT used.
 */
class PenaltyRuleResolver
{
    public const SCHEMES = ['fixed_daily', 'daily_percentage', 'fixed_weekly', 'weekly_percentage', 'one_time', 'monthly_percentage'];

    /** @var array<int, array<string, mixed>>|null */
    private ?array $byId = null;

    /** @var array<string, array<string, mixed>>|null */
    private ?array $byType = null;

    /** @var array<string, mixed>|null */
    private ?array $default = null;

    /**
     * @return array{scheme:string,value_mode:string,amount_or_rate:float,penalty_base:string,rule_id:int|null,rule_name:string,rule_found:bool,source:string}
     */
    public function resolve(?string $penaltyScheme): array
    {
        $this->load();

        $raw = trim((string) $penaltyScheme);
        $scheme = strtolower($raw);
        $rule = null;

        if (preg_match('/^rule_(\d+)$/i', $raw, $matches) === 1) {
            $rule = $this->byId[(int) $matches[1]] ?? null;
        } else {
            if (!in_array($scheme, self::SCHEMES, true)) {
                $scheme = 'daily_percentage';
            }
            $rule = $this->byType[$scheme] ?? null;
        }

        if ($rule) {
            return $rule + ['rule_found' => true, 'source' => 'loan_rule'];
        }

        // Rule missing or switched off: use the microfinance rule from Penalty settings.
        if ($this->default) {
            return $this->default + ['rule_found' => false, 'source' => 'settings_default'];
        }

        $type = in_array($scheme, self::SCHEMES, true) ? $scheme : 'daily_percentage';

        return [
            'scheme' => $type,
            'value_mode' => self::defaultMode($type),
            'amount_or_rate' => 0.0,
            'penalty_base' => 'installment_amount',
            'rule_id' => null,
            'rule_name' => '',
            'rule_found' => false,
            'source' => 'none',
        ];
    }

    public static function defaultMode(string $type): string
    {
        return in_array($type, ['daily_percentage', 'weekly_percentage', 'monthly_percentage'], true) ? 'percentage' : 'amount';
    }

    private function load(): void
    {
        if ($this->byId !== null) {
            return;
        }

        $this->byId = [];
        $this->byType = [];

        $rules = LoanPenaltyRule::query()
            ->where('applicable_for', 'microfinance')
            ->where('is_active', true)
            ->orderBy('display_order')
            ->orderBy('id')
            ->get(['id', 'identification', 'penalty_type', 'value_mode', 'amount_or_rate', 'penalty_base']);

        foreach ($rules as $rule) {
            $id = (int) $rule->id;
            $type = strtolower(trim((string) ($rule->penalty_type ?? '')));
            if ($id <= 0) {
                continue;
            }
            if (!in_array($type, self::SCHEMES, true)) {
                $type = 'daily_percentage';
            }

            $mode = strtolower(trim((string) ($rule->value_mode ?? '')));
            if (!in_array($mode, ['amount', 'percentage'], true)) {
                $mode = self::defaultMode($type);
            }

            $base = (string) ($rule->penalty_base ?? '');
            if (!in_array($base, ['installment_amount', 'arrears_amount', 'loan_amount'], true)) {
                $base = 'installment_amount';
            }

            $normalized = [
                'scheme' => $type,
                'value_mode' => $mode,
                'amount_or_rate' => max((float) ($rule->amount_or_rate ?? 0), 0),
                'penalty_base' => $base,
                'rule_id' => $id,
                'rule_name' => (string) ($rule->identification ?? ''),
            ];

            $this->byId[$id] = $normalized;
            $this->default ??= $normalized;
            if (!isset($this->byType[$type])) {
                $this->byType[$type] = $normalized;
            }
        }
    }
}
