@echo off
REM Runs the Laravel scheduler once. Windows Task Scheduler calls this every minute;
REM Laravel then decides which jobs are due (e.g. microfinance arrears at 00:10).
cd /d "%~dp0..\.."
"C:\xampp\php\php.exe" artisan schedule:run >nul 2>&1
