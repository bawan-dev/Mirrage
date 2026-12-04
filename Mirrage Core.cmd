@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0Start-Mirrage-Test.ps1" -Core -OpenBrowser
if errorlevel 1 pause
