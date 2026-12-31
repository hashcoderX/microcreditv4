<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** One arrears reminder: an SMS (sent / failed) or a printed letter. Written by ArrearsReminderService. */
class ArrearsReminder extends Model
{
    protected $fillable = [
        'module',
        'loan_id',
        'reference',
        'branch_id',
        'channel',
        'letter_type',
        'status',
        'phone',
        'message',
        'error',
        'arrears_amount',
        'installments_late',
        'user_id',
    ];

    protected $casts = [
        'arrears_amount' => 'float',
        'installments_late' => 'float',
    ];
}
