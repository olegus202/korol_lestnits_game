@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if not errorlevel 1 goto run_node

where python >nul 2>nul
if not errorlevel 1 goto run_python

echo Node.js or Python was not found.
echo Install Node.js from https://nodejs.org and run start.bat again.
pause
exit /b 1

:run_node
chcp 65001 >nul
title Korol Lestnits - local server
node server.mjs %*
if errorlevel 1 pause
goto :eof

:run_python
chcp 65001 >nul
title Korol Lestnits - local server (Python)
echo Node.js not found - starting the Python static server on port 5173...
start "" "http://127.0.0.1:5173/"
python -m http.server 5173 --bind 127.0.0.1
pause
goto :eof
