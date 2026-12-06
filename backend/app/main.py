from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy import text
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .db import Base, add_missing_columns, engine
from .routers import assistant, git, projects, runs, terminal


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Phase 0: create tables directly. Switch to Alembic migrations before real data.
    Base.metadata.create_all(engine)
    added = add_missing_columns()
    if added:
        print("Added database columns:", ", ".join(added))
    # Runs can't survive a server restart (they run in a thread of this process).
    from .db import SessionLocal
    from .models import Run
    with SessionLocal() as db:
        for run in db.query(Run).filter(Run.status.in_(["queued", "running"])):
            run.status = "failed"
            run.log = (run.log or "") + "\n✖ The server restarted while this run was in progress."
        db.commit()
    yield


app = FastAPI(
    title="Architecture Canvas API",
    lifespan=lifespan,
    # FastAPI's built-in OpenTelemetry crashes with the installed opentelemetry-api; not needed locally.
    telemetry={"tracing": False, "metrics": False, "logs": False},
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(projects.router)
app.include_router(assistant.router)
app.include_router(assistant.models_router)
app.include_router(git.router)
app.include_router(runs.router)
app.include_router(runs.sandbox_router)
app.include_router(terminal.router)


@app.get("/", include_in_schema=False)
def root():
    """This port is the API only. The app itself runs on the frontend port."""
    return {"message": "Architecture Canvas API. Open the app at http://localhost:5173", "docs": "/docs"}


@app.get("/health")
def health():
    """Quick check that the server runs, and which database it uses."""
    with engine.connect() as c:
        c.execute(text("SELECT 1"))
    return {"status": "ok", "database": engine.dialect.name}
