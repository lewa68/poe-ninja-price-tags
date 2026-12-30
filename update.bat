@echo off
rem Pulls the latest version. The extension reloads itself when it sees a new version on disk.
rem "update.bat quiet" is what the background task runs: no pause, output goes to update.log.
cd /d "%~dp0"
if "%1"=="" (
  git pull --ff-only
  pause
) else (
  git pull --ff-only > update.log 2>&1
)
