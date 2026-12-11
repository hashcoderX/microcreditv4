<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use App\Services\System\NightJobSettings;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::command('savings:apply-monthly-interest')
    ->dailyAt('23:55')
    ->withoutOverlapping()
    ->name('savings-monthly-interest');

// Night jobs below can be turned On / Off in Company Settings → System admin (NightJobSettings).
Schedule::command('microfinance:recalculate-arrears')
    ->dailyAt('00:10')
    ->when(fn () => NightJobSettings::isEnabled('microfinance_arrears'))
    ->timezone(config('app.business_timezone', 'Asia/Colombo'))
    ->withoutOverlapping()
    ->appendOutputTo(storage_path('logs/microfinance-arrears.log'))
    ->name('microfinance-recalculate-arrears');

// Finance leasing: bring arrears and due dates up to today (no longer done when the list is opened).
Schedule::command('finance:recalculate-arrears --apply')
    ->dailyAt('00:15')
    ->when(fn () => NightJobSettings::isEnabled('finance_arrears'))
    ->timezone(config('app.business_timezone', 'Asia/Colombo'))
    ->withoutOverlapping()
    ->appendOutputTo(storage_path('logs/finance-arrears.log'))
    ->name('finance-recalculate-arrears');

// Speed Draft: add unpaid interest to the draft value after due date + grace (see config/finance.php).
// Switch in System admin. If never saved there, FINANCE_SPEED_DRAFT_AUTO_ARREARS in .env decides (off by default).
Schedule::command('finance:speed-draft-arrears --apply')
    ->dailyAt('00:20')
    ->timezone(config('app.business_timezone', 'Asia/Colombo'))
    ->withoutOverlapping()
    ->when(fn () => NightJobSettings::isEnabled('speed_draft_arrears'))
    ->name('finance-speed-draft-arrears');

Schedule::command('cache:prune-expired-database --chunk=1000')
    ->everyThirtyMinutes()
    ->withoutOverlapping()
    ->name('cache-prune-expired-database');
