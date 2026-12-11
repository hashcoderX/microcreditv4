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
