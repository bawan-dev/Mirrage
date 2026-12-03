@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0Start-Mirrage-Test.ps1" -OpenBrowser -LocalVoice -Household -HelloOnLaunch -OllamaModel qwen2.5:1.5b -ApiPort 8808 -WebPort 8809
if errorlevel 1 pause
