# Architecture Canvas

A workspace for designing a system as a diagram of component blocks (Database, API, Backend, Frontend...)
and handing parts of it to Claude, which implements them on a git branch and reports back.

## Structure
- `backend/`  FastAPI + SQLAlchemy + PostgreSQL
- `frontend/` React + Vite + React Flow (`@xyflow/react`)
- `docs/`     roadmap and [HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md) (file-by-file guide, Hebrew)

## Run locally
Easiest: in VS Code, **Terminal > Run Task**:
1. `2. Backend: install` and `3. Frontend: install` (first time only)
2. Copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY` (needed for AI Draw, chat and task suggestions)
3. `Run app (backend + frontend)`, then open http://localhost:5173

The default database is SQLite (`backend/canvas.db`), no setup needed.
For Postgres: `docker compose up -d db` and switch `DATABASE_URL` in `.env`.

Manual commands:
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate        # Windows  (source .venv/bin/activate on Mac/Linux)
pip install -r requirements.txt
uvicorn app.main:app --reload # http://localhost:8000/docs

cd ../frontend
npm install
npm run dev                   # http://localhost:5173
```

Tests (no API key needed, Claude is faked): `Backend: test` task, or
`python -m tests.test_ai_draw` and `python -m tests.test_assistant` from `backend/`.
