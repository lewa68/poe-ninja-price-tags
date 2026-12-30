@echo off
rem Updates the folder to the newest release. The extension reloads itself when it sees a new version on disk.
rem "update.bat quiet" is what the background task runs: no pause, results go to update.log.
rem Everything below is one block on purpose: the update may replace this very file while it runs.
cd /d "%~dp0"
if "%1"=="" (powershell -NoProfile -ExecutionPolicy Bypass -File "tools\update.ps1" & pause & exit /b) else (powershell -NoProfile -ExecutionPolicy Bypass -File "tools\update.ps1" -Quiet & exit /b)
