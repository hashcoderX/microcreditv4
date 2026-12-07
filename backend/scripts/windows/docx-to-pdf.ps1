# Converts a .docx file to PDF with Microsoft Word (keeps the exact layout and Sinhala text).
# Used by App\Services\Documents\DocxPdfConverter. Exit code 0 = PDF created.
param(
    [Parameter(Mandatory = $true)][string]$InputPath,
    [Parameter(Mandatory = $true)][string]$OutputPath
)

$ErrorActionPreference = 'Stop'

# "php artisan serve" starts the web server with almost no environment variables.
# Fill the user's folders from Windows itself (it knows the logged-in user), so Word
# has a profile, AppData and a temp folder and does not stop at a first-run dialog.
function Set-EnvIfEmpty([string]$Name, [string]$Value) {
    if ([string]::IsNullOrEmpty([Environment]::GetEnvironmentVariable($Name)) -and -not [string]::IsNullOrEmpty($Value)) {
        [Environment]::SetEnvironmentVariable($Name, $Value)
    }
}
$profileDir = [Environment]::GetFolderPath('UserProfile')
Set-EnvIfEmpty 'USERPROFILE' $profileDir
Set-EnvIfEmpty 'APPDATA' ([Environment]::GetFolderPath('ApplicationData'))
Set-EnvIfEmpty 'LOCALAPPDATA' ([Environment]::GetFolderPath('LocalApplicationData'))
Set-EnvIfEmpty 'USERNAME' ([Environment]::UserName)
Set-EnvIfEmpty 'COMPUTERNAME' ([Environment]::MachineName)
if (-not [string]::IsNullOrEmpty($profileDir)) {
    Set-EnvIfEmpty 'HOMEDRIVE' ($profileDir.Substring(0, 2))
    Set-EnvIfEmpty 'HOMEPATH' ($profileDir.Substring(2))
    $userTemp = Join-Path $profileDir 'AppData\Local\Temp'
    if (Test-Path $userTemp) {
        # Replace a temp folder that is missing or not ours (for example C:\Windows).
        foreach ($name in 'TEMP', 'TMP') {
            $current = [Environment]::GetEnvironmentVariable($name)
            if ([string]::IsNullOrEmpty($current) -or -not (Test-Path $current)) {
                [Environment]::SetEnvironmentVariable($name, $userTemp)
            }
        }
    }
}

$word = $null
$doc = $null
$exitCode = 1
try {
    $word = New-Object -ComObject Word.Application
    $word.Visible = $false
    $word.DisplayAlerts = 0              # wdAlertsNone
    $word.AutomationSecurity = 3         # msoAutomationSecurityForceDisable (no macros)
    try { $word.Options.DoNotPromptForConvert = $true } catch { }
    try { $word.Options.ConfirmConversions = $false } catch { }

    # Open(FileName, ConfirmConversions, ReadOnly, AddToRecentFiles)
    $doc = $word.Documents.Open($InputPath, $false, $true, $false)
    # ExportAsFixedFormat(OutputFileName, ExportFormat 17 = PDF)
    $doc.ExportAsFixedFormat($OutputPath, 17)
    $exitCode = 0
}
catch {
    [Console]::Error.WriteLine($_.Exception.Message)
}
finally {
    # Word COM needs [ref] arguments here; without it Quit fails and Word stays open.
    # 0 = wdDoNotSaveChanges
    if ($doc -ne $null) { try { $doc.Close([ref]0) | Out-Null } catch { [Console]::Error.WriteLine('Close: ' + $_.Exception.Message) } }
    if ($word -ne $null) { try { $word.Quit([ref]0) | Out-Null } catch { [Console]::Error.WriteLine('Quit: ' + $_.Exception.Message) } }
    if ($doc -ne $null) { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($doc) | Out-Null }
    if ($word -ne $null) { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null }
    [GC]::Collect()
    [GC]::WaitForPendingFinalizers()
}
exit $exitCode
