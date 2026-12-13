@echo off
cd /d "%~dp0"
echo Starting KinoVault at http://127.0.0.1:3001 ...
start "" http://127.0.0.1:3001
node server/index.mjs
pause
