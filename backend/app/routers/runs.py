"""Build with Claude: start a run, follow its log, cancel it."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import gitops, models, runner, sandbox, schemas
from ..config import settings
from ..db import get_db
from .projects import _child, _project

router = APIRouter(prefix="/projects/{project_id}/runs", tags=["runs"])
sandbox_router = APIRouter(prefix="/sandbox", tags=["runs"])


@sandbox_router.get("")
def sandbox_status():
    """Can Build with Claude run in the Docker sandbox right now? If not, what's missing."""
    return sandbox.status()


@router.get("", response_model=list[schemas.RunSummary])
def list_runs(project_id: str, db: Session = Depends(get_db)):
    _project(db, project_id)
    q = select(models.Run).where(models.Run.project_id == project_id).order_by(models.Run.created_at.desc()).limit(20)
    return list(db.scalars(q))


@router.post("", response_model=schemas.RunOut, status_code=201)
def start_run(project_id: str, body: schemas.RunIn, db: Session = Depends(get_db)):
    p = _project(db, project_id)
    if not gitops.is_repo(p.local_path):
        raise HTTPException(400, "Create or link a git repo for this project first (Git tab).")
    running = db.scalars(select(models.Run).where(models.Run.project_id == p.id, models.Run.status.in_(["queued", "running"]))).first()
    if running:
        raise HTTPException(409, "Claude is already working on this project. Wait for it to finish or cancel it.")
    task = _child(db, models.Task, body.task_id, p.id) if body.task_id else None
    for bid in body.block_ids:
        _child(db, models.Block, bid, p.id)
    use_sandbox = body.sandbox if body.sandbox is not None else settings.claude_sandbox == "docker"
    if use_sandbox:
        st = sandbox.status()
        if not st["ready"]:
            raise HTTPException(400, f"Sandbox not ready: {st['problem']}")
    title, prompt = runner.build_prompt(p, body.block_ids, task, body.focus, body.instructions)
    run = models.Run(project_id=p.id, task_id=task.id if task else None, title=title, prompt=prompt,
                     status="queued", sandbox=use_sandbox)
    db.add(run)
    db.commit()
    db.refresh(run)
    runner.start(run.id)
    return run


@router.get("/{run_id}", response_model=schemas.RunOut)
def get_run(project_id: str, run_id: str, db: Session = Depends(get_db)):
    return _child(db, models.Run, run_id, project_id)


@router.post("/{run_id}/cancel", response_model=schemas.RunOut)
def cancel_run(project_id: str, run_id: str, db: Session = Depends(get_db)):
    run = _child(db, models.Run, run_id, project_id)
    if run.status not in ("queued", "running"):
        raise HTTPException(400, "This run has already finished.")
    runner.cancel(run.id)
    db.refresh(run)
    return run
