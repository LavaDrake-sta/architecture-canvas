# Architecture Canvas

A workspace for designing a system as a diagram of component blocks (Database, API, Backend, Frontend...)
and handing parts of it to Claude, which implements them on a git branch and reports back.

## Structure
- `backend/`  FastAPI + SQLAlchemy + PostgreSQL
- `frontend/` React + Vite + React Flow (`@xyflow/react`)
- `docs/`     data model and roadmap

## Run locally (phase 0)
```bash
# 1. database
docker compose up -d db

# 2. backend
cd backend
python -m venv .venv
.venv\Scripts\activate        # Windows  (source .venv/bin/activate on Mac/Linux)
pip install -r requirements.txt
copy ..\.env.example ..\.env  # then edit values
uvicorn app.main:app --reload # http://localhost:8000/docs

# 3. frontend
cd ../frontend
npm install
npm run dev                   # http://localhost:5173
```
