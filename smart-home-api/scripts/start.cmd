@echo off
rem Applies migrations, then starts the API. Works from cmd.exe and PowerShell (.\scripts\start.cmd).
rem Optional env vars: HOST (default 127.0.0.1), PORT (default 8000).
setlocal
cd /d "%~dp0.."
if not exist ".venv\Scripts\uvicorn.exe" (
  echo Virtualenv not found. Run: python -m venv .venv ^&^& .venv\Scripts\pip install -e ".[dev]"
  exit /b 1
)
if "%HOST%"=="" set HOST=127.0.0.1
if "%PORT%"=="" set PORT=8000
.venv\Scripts\alembic upgrade head || exit /b 1
.venv\Scripts\uvicorn app.main:app --host %HOST% --port %PORT%
