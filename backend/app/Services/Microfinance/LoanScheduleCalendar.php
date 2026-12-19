<?php

namespace App\Services\Microfinance;

use App\Models\MicrofinanceHoliday;
use Carbon\Carbon;

/**
 * Single source of truth for microfinance repayment dates: moving a date by one
 * repayment step, aligning weekly/monthly loans to the center meeting day and
 * skipping active holidays. Used by payment posting and the nightly arrears job
 * so both always land on the same schedule dates.
 */
class LoanScheduleCalendar
{
    /** @var array<string, true>|null */
    private ?array $holidayLookup = null;

    public function shift(\DateTimeImmutable $date, string $refundOption, int $steps = 1, ?string $meetingDay = null): \DateTimeImmutable
    {
        $alignToMeetingDay = $refundOption !== 'day';

        if ($steps === 0) {
            $base = $alignToMeetingDay ? $this->alignToMeetingDay($date, $meetingDay) : $date;

            return $this->skipHolidays($base);
        }

        $interval = match ($refundOption) {
            'day' => '+1 day',
            'week' => '+7 days',
            default => '+1 month',
        };

        $cursor = $date;
        for ($i = 0, $n = abs($steps); $i < $n; $i++) {
            if ($alignToMeetingDay) {
                // Step from the meeting date itself, not from the day a holiday pushed it to.
                // Otherwise Tue (Mon was a holiday) + 7 days lands on Tue and then jumps to the
                // Monday after, skipping a whole meeting.
                $cursor = $this->alignBackToMeetingDay($cursor, $meetingDay);
            }
            $cursor = $cursor->modify($steps > 0 ? $interval : str_replace('+', '-', $interval));
            if ($alignToMeetingDay) {
                $cursor = $this->alignToMeetingDay($cursor, $meetingDay);
            }
            $cursor = $this->skipHolidays($cursor);
        }

        return $cursor;
    }

    /**
     * All due dates of a loan (one per term). The first due date is anchored on loan_end_date
     * the same way approval sets it (end = first due + (terms - 1) steps), then each step skips
     * holidays / aligns to the meeting day. Holidays push dates forward, so the schedule may run
     * past loan_end_date. Null when the loan has no valid end date.
     * Used by the nightly arrears job and the arrears checker, so both count the same dates.
     *
     * @return list<\DateTimeImmutable>|null
     */
    public function loanDueDates(?string $loanEndDate, string $refundOption, int $termCount, ?string $meetingDay = null): ?array
    {
        $raw = substr(trim((string) $loanEndDate), 0, 10);
        if ($raw === '') {
            return null;
        }
        try {
            $endDate = new \DateTimeImmutable($raw);
        } catch (\Throwable) {
            return null;
        }

        $termCount = max($termCount, 1);
        $unit = match ($refundOption) {
            'day' => 'day',
            'week' => 'week',
            default => 'month',
        };
        $schedule = [$this->normalize($endDate->modify('-' . ($termCount - 1) . ' ' . $unit), $refundOption, $meetingDay)];
        for ($i = 1; $i < $termCount; $i++) {
            $schedule[] = $this->shift($schedule[$i - 1], $refundOption, 1, $meetingDay);
        }

        return $schedule;
    }

    /** Normalise a schedule date: meeting day (non-daily loans) and holiday skip. */
    public function normalize(\DateTimeImmutable $date, string $refundOption, ?string $meetingDay = null): \DateTimeImmutable
    {
        return $this->shift($date, $refundOption, 0, $meetingDay);
    }

    public function alignToMeetingDay(\DateTimeImmutable $date, ?string $meetingDay): \DateTimeImmutable
    {
        $dayMap = ['sunday' => 0, 'monday' => 1, 'tuesday' => 2, 'wednesday' => 3, 'thursday' => 4, 'friday' => 5, 'saturday' => 6];
        $day = strtolower(trim((string) $meetingDay));
        if (!isset($dayMap[$day])) {
            return $date;
        }

        $delta = ($dayMap[$day] - (int) $date->format('w') + 7) % 7;

        return $date->modify('+' . $delta . ' days');
    }

    /** The meeting day on or before the date (unchanged when there is no valid meeting day). */
    public function alignBackToMeetingDay(\DateTimeImmutable $date, ?string $meetingDay): \DateTimeImmutable
    {
        $forward = $this->alignToMeetingDay($date, $meetingDay);
        if ($forward == $date) {
            return $date;
        }

        return $forward->modify('-7 days');
    }

    public function skipHolidays(\DateTimeImmutable $date): \DateTimeImmutable
    {
        $holidays = $this->holidays();
        $cursor = $date;
        while (isset($holidays[$cursor->format('Y-m-d')])) {
            $cursor = $cursor->modify('+1 day');
        }

        return $cursor;
    }

    /** @return array<string, true> */
    private function holidays(): array
    {
        if ($this->holidayLookup === null) {
            $this->holidayLookup = [];
            foreach (MicrofinanceHoliday::query()->where('is_active', true)->pluck('holiday_date') as $date) {
                $this->holidayLookup[Carbon::parse((string) $date)->toDateString()] = true;
            }
        }

        return $this->holidayLookup;
    }
}
