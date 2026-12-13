#!/usr/bin/env bash
# Applies migrations, then starts the API (Linux/macOS/Git Bash).
# Optional env vars: HOST (default 127.0.0.1), PORT (default 8000).
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -x .venv/Scripts/uvicorn.exe ]; then BIN=.venv/Scripts; else BIN=.venv/bin; fi
if [ ! -d .venv ]; then
  echo "Virtualenv not found. Run: python -m venv .venv && $BIN/pip install -e '.[dev]'" >&2
  exit 1
fi
"$BIN/alembic" upgrade head
exec "$BIN/uvicorn" app.main:app --host "${HOST:-127.0.0.1}" --port "${PORT:-8000}"
