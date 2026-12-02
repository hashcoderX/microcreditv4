<?php

return [
    /*
    | Speed Draft automatic arrears.
    |
    | When a Speed Draft monthly interest is not paid by its due date + grace days, the
    | unpaid interest is added to the draft value (shown as arrears) and the next interest
    | is calculated on the new draft value.
    |
    | grace_days: used when the loan has no repayment_plan.grace_period_days of its own.
    | auto_arrears_enabled: turns on the daily scheduled run (finance:speed-draft-arrears --apply).
    | Keep it off until the dry run has been checked by the owner.
    */
    'speed_draft_grace_days' => (int) env('FINANCE_SPEED_DRAFT_GRACE_DAYS', 3),
    'speed_draft_auto_arrears_enabled' => (bool) env('FINANCE_SPEED_DRAFT_AUTO_ARREARS', false),
];
