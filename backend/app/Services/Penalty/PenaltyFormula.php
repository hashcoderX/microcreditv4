<?php

namespace App\Services\Penalty;

/**
 * One place for the penalty formula of a penalty scheme (loan_penalty_rules).
 * Used by microfinance collections and the mortgage Payment History.
 *
 * value_mode "percentage": rate% of the base amount; "amount": a fixed amount (base is not used).
 *  - daily schemes (fixed_daily, daily_percentage): per late day
 *  - weekly schemes (fixed_weekly, weekly_percentage): per late week (late days / 7)
 *  - monthly_percentage: per late month (late days / 30)
 *  - one_time: once, not per day
 */
class PenaltyFormula
{
    /** Penalty for a number of late days (all schemes except one_time). Not rounded. */
    public static function forLateDays(string $scheme, string $valueMode, float $rateOrAmount, float $baseAmount, float $lateDays): float
    {
        if ($lateDays <= 0 || $rateOrAmount <= 0) {
            return 0.0;
        }

        $periods = match ($scheme) {
            'fixed_weekly', 'weekly_percentage' => $lateDays / 7,
            'monthly_percentage' => $lateDays / 30,
            default => $lateDays,
        };

        $amount = $valueMode === 'percentage'
            ? (max($baseAmount, 0) * $rateOrAmount * $periods) / 100
            : $rateOrAmount * $periods;

        return max($amount, 0.0);
    }

    /** One-time penalty. Not rounded. */
    public static function oneTime(string $valueMode, float $rateOrAmount, float $baseAmount): float
    {
        if ($rateOrAmount <= 0) {
            return 0.0;
        }

        $amount = $valueMode === 'percentage'
            ? (max($baseAmount, 0) * $rateOrAmount) / 100
            : $rateOrAmount;

        return max($amount, 0.0);
    }
}
