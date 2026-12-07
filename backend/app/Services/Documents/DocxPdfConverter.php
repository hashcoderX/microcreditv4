<?php

namespace App\Services\Documents;

use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Turns a .docx file into a PDF with the same layout.
 *
 * Tries, in order:
 *   1. LibreOffice, when DOCUMENT_PDF_LIBREOFFICE_PATH is set in .env (path to soffice.exe).
 *   2. Microsoft Word on Windows (scripts/windows/docx-to-pdf.ps1).
 * Returns null when no converter works.
 */
class DocxPdfConverter
{
    private const TIMEOUT_SECONDS = 90;

    public function convert(string $docxPath): ?string
    {
        $pdfPath = preg_replace('/\.docx$/i', '.pdf', $docxPath) ?: ($docxPath . '.pdf');

        $libreOffice = trim((string) config('services.documents.libreoffice_path', ''));
        if ($libreOffice !== '' && is_file($libreOffice)) {
            $this->run([$libreOffice, '--headless', '--convert-to', 'pdf', '--outdir', dirname($docxPath), $docxPath], 'libreoffice', PHP_OS_FAMILY === 'Windows' ? $this->windowsEnv() : null);
            if ($this->isPdf($pdfPath)) {
                return $pdfPath;
            }
        }

        if (PHP_OS_FAMILY === 'Windows' && config('services.documents.use_ms_word', true)) {
            $script = base_path('scripts/windows/docx-to-pdf.ps1');
            $systemRoot = $this->windowsEnv()['SystemRoot'];
            $powershell = $systemRoot . '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
            $this->run([
                is_file($powershell) ? $powershell : 'powershell.exe',
                '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
                '-File', $script, '-InputPath', realpath($docxPath) ?: $docxPath, '-OutputPath', $pdfPath,
            ], 'ms_word', $this->windowsEnv());
            if ($this->isPdf($pdfPath)) {
                return $pdfPath;
            }
        }

        return null;
    }

    /**
     * Windows variables PowerShell and Word need. "php artisan serve" passes only a few
     * variables to the web server; without SystemRoot PowerShell stops with error 8009001d.
     *
     * @return array<string, string>
     */
    private function windowsEnv(): array
    {
        $get = static fn (string $name): string => (string) (getenv($name) ?: ($_SERVER[$name] ?? $_ENV[$name] ?? ''));

        $systemRoot = $get('SystemRoot') ?: ($get('windir') ?: 'C:\\Windows');
        $systemDrive = $get('SystemDrive') ?: substr($systemRoot, 0, 2);
        $userProfile = $get('USERPROFILE');
        $temp = $get('TEMP') ?: ($get('TMP') ?: storage_path('app/tmp'));

        $env = [
            'SystemRoot' => $systemRoot,
            'windir' => $systemRoot,
            'SystemDrive' => $systemDrive,
            'TEMP' => $temp,
            'TMP' => $temp,
            'PATH' => $get('PATH') ?: ($systemRoot . '\\System32;' . $systemRoot . ';' . $systemRoot . '\\System32\\WindowsPowerShell\\v1.0\\'),
            'PATHEXT' => $get('PATHEXT') ?: '.COM;.EXE;.BAT;.CMD',
            'ComSpec' => $get('ComSpec') ?: ($systemRoot . '\\System32\\cmd.exe'),
            'ProgramData' => $get('ProgramData') ?: ($systemDrive . '\\ProgramData'),
            'ProgramFiles' => $get('ProgramFiles') ?: ($systemDrive . '\\Program Files'),
            'ProgramFiles(x86)' => $get('ProgramFiles(x86)') ?: ($systemDrive . '\\Program Files (x86)'),
            'CommonProgramFiles' => $get('CommonProgramFiles') ?: ($systemDrive . '\\Program Files\\Common Files'),
            'PSModulePath' => $get('PSModulePath') ?: ($systemRoot . '\\System32\\WindowsPowerShell\\v1.0\\Modules'),
        ];
        foreach (['USERPROFILE', 'USERNAME', 'USERDOMAIN', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'COMPUTERNAME', 'PUBLIC', 'ALLUSERSPROFILE'] as $name) {
            $value = $get($name);
            if ($value !== '') {
                $env[$name] = $value;
            }
        }
        if ($userProfile !== '') {
            $env['APPDATA'] ??= $userProfile . '\\AppData\\Roaming';
            $env['LOCALAPPDATA'] ??= $userProfile . '\\AppData\\Local';
        }

        return $env;
    }

    /** @param  array<string, string>|null  $env */
    /**
     * Runs the converter. Uses proc_open with output files in storage/app/tmp (not the
     * system temp folder): under "php artisan serve" TEMP may be missing, and the system
     * temp folder then falls back to C:\Windows, which is not writable.
     *
     * @param  array<string, string>|null  $env
     */
    private function run(array $command, string $converter, ?array $env = null): void
    {
        $workDir = storage_path('app/tmp/agreements');
        if (!is_dir($workDir)) {
            @mkdir($workDir, 0775, true);
        }
        $outFile = $workDir . DIRECTORY_SEPARATOR . 'convert_' . bin2hex(random_bytes(6)) . '.log';
        $errFile = $outFile . '.err';

        try {
            $process = proc_open(
                $command,
                [
                    0 => ['file', PHP_OS_FAMILY === 'Windows' ? 'NUL' : '/dev/null', 'r'],
                    1 => ['file', $outFile, 'w'],
                    2 => ['file', $errFile, 'w'],
                ],
                $pipes,
                null,
                $env,
                ['bypass_shell' => true]
            );
            if (!is_resource($process)) {
                throw new \RuntimeException('Could not start the converter.');
            }

            $deadline = microtime(true) + self::TIMEOUT_SECONDS;
            $status = proc_get_status($process);
            while ($status['running'] && microtime(true) < $deadline) {
                usleep(200000);
                $status = proc_get_status($process);
            }
            if ($status['running']) {
                proc_terminate($process);
                proc_close($process);
                throw new \RuntimeException('The converter took longer than ' . self::TIMEOUT_SECONDS . ' seconds and was stopped.');
            }
            proc_close($process);

            $exitCode = (int) $status['exitcode'];
            if ($exitCode !== 0) {
                Log::warning('DOCX to PDF conversion failed', [
                    'converter' => $converter,
                    'exit_code' => $exitCode,
                    // PowerShell writes UTF-16 errors; drop the NUL bytes so the log is readable.
                    'error' => mb_substr(trim(str_replace("\0", '', (string) @file_get_contents($errFile))), 0, 500),
                ]);
            }
        } catch (Throwable $e) {
            Log::warning('DOCX to PDF conversion failed', ['converter' => $converter, 'error' => $e->getMessage()]);
        } finally {
            @unlink($outFile);
            @unlink($errFile);
        }
    }

    private function isPdf(string $path): bool
    {
        if (!is_file($path) || filesize($path) < 100) {
            return false;
        }
        $handle = fopen($path, 'rb');
        $head = $handle ? (string) fread($handle, 5) : '';
        if ($handle) {
            fclose($handle);
        }

        return $head === '%PDF-';
    }
}
