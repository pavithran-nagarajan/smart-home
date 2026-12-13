# smart-home-api

FastAPI backend for the smart home CCTV system. Requires Python 3.14.

## Setup
```
python -m venv .venv
.venv\Scripts\activate        # Windows (PowerShell); on Linux: source .venv/bin/activate
pip install -e ".[dev]"
copy .env.example .env        # optional; defaults work
```

## Run
```
uvicorn app.main:app --host 127.0.0.1 --port 8000
```
Check: `GET http://127.0.0.1:8000/health` returns `{"status":"ok"}`.

## Migrate
Migrations arrive in a later task (`alembic upgrade head`).

## Test and check
```
ruff check .
mypy app
pytest -q
```
