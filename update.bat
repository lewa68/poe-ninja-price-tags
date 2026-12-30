@echo off
rem Pulls the latest version. The extension reloads itself next time a poe.ninja build page is opened.
rem Run "update.bat quiet" from Task Scheduler to skip the pause.
cd /d "%~dp0"
git pull --ff-only
if "%1"=="" pause
