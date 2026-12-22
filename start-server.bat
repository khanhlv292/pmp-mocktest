@echo off
setlocal
cd /d "%~dp0"

set "PYTHON_CMD="
where py >nul 2>nul
if not errorlevel 1 (
  py -3 --version >nul 2>nul
  if not errorlevel 1 set "PYTHON_CMD=py -3"
)

if not defined PYTHON_CMD (
  where python >nul 2>nul
  if not errorlevel 1 (
    python -c "import sys; sys.exit(0 if sys.version_info[0] == 3 else 1)" >nul 2>nul
    if not errorlevel 1 set "PYTHON_CMD=python"
  )
)

if not defined PYTHON_CMD goto no_python

echo Starting PMP Mock Test at http://127.0.0.1:8000
echo Keep this window open. Press Ctrl+C to stop the server.
start "" "http://127.0.0.1:8000"
%PYTHON_CMD% -m http.server 8000 --bind 127.0.0.1
echo.
echo Local server stopped.
pause
exit /b

:no_python
echo Python 3 was not found. Install Python 3 and make sure "py" or "python" is on PATH.
pause
exit /b 1
