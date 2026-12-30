# Switches the folder to the newest released version (the highest vX.Y.Z tag on GitHub).
# Work in progress on the main branch is ignored: only releases reach the user.
param([switch]$Quiet)

$dir = Split-Path -Parent $PSScriptRoot
Set-Location $dir
$log = Join-Path $dir 'update.log'

function Say([string]$message) {
  $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message
  if ($Quiet) { Add-Content -Path $log -Value $line -Encoding UTF8 } else { Write-Host $line }
}

if ($Quiet -and (Test-Path $log) -and ((Get-Item $log).Length -gt 200kb)) { Remove-Item $log -Force }

if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Say 'git not found'; exit 1 }

$out = (& git fetch --tags --force origin 2>&1 | Out-String).Trim()
if ($LASTEXITCODE -ne 0) { Say "fetch failed: $out"; exit 1 }

$latest = @(& git tag --list 'v*' --sort=-v:refname)[0]
if (-not $latest) { Say 'no release tags found'; exit 1 }

$current = (& git describe --tags --exact-match HEAD 2>$null | Out-String).Trim()
if ($current -eq $latest) { Say "up to date: $latest"; exit 0 }

$out = (& git checkout --quiet --force --detach $latest 2>&1 | Out-String).Trim()
if ($LASTEXITCODE -ne 0) { Say "checkout of $latest failed: $out"; exit 1 }

Say "updated to $latest"
exit 0
