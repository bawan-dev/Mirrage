@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0Start-Mirrage-Test.ps1" -OpenBrowser -AutoPorts -LocalVoice -OllamaModel qwen2.5:1.5b
if errorlevel 1 pause
