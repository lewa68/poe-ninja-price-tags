@echo off
rem Removes the background update task.
schtasks /Delete /TN "poe-ninja-price-tags-update" /F
pause
