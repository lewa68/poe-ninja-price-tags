# Registers an hourly background task that switches the folder to the newest release from GitHub.
# No admin rights needed. The extension reloads itself when it sees a new version on disk.
$ErrorActionPreference = 'Stop'
$taskName = 'poe-ninja-price-tags-update'
$dir = Split-Path -Parent $PSScriptRoot
$bat = Join-Path $dir 'update.bat'

if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Write-Host 'git not found. Install Git for Windows first: https://git-scm.com/download/win' -ForegroundColor Red; exit 1 }
if (-not (Test-Path (Join-Path $dir '.git'))) { Write-Host 'This folder is not a git clone. Clone the repository with "git clone" and run this script from the clone.' -ForegroundColor Red; exit 1 }

# conhost --headless runs the batch file without flashing a console window
$argument = '--headless cmd.exe /c ""' + $bat + '" quiet"'
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument $argument -WorkingDirectory $dir
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Hours 1)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description 'Updates poe.ninja Price Tags to the newest GitHub release every hour' -Force | Out-Null

Write-Host "Done. Task '$taskName' will run every hour." -ForegroundColor Green
Write-Host 'Checking for the newest release right now...'
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'update.ps1')
if ($LASTEXITCODE -ne 0) { Write-Host 'The update check failed. Fix it (usually: sign in to GitHub in the window git opens), otherwise updates will not arrive.' -ForegroundColor Yellow }
