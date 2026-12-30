@echo off
rem One-time setup: registers an hourly background update task (no admin rights needed).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\install-autoupdate.ps1"
pause
