"""Claude as a teammate: the project chat and AI task suggestions."""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import ai, models, schemas
from ..db import get_db
from .projects import _project

router = APIRouter(prefix="/projects", tags=["assistant"])


def _messages(db: Session, project_id: str) -> list[models.ChatMessage]:
    # Query fresh from the database: the session keeps objects after commit (expire_on_commit=False),
    # so project.messages could be out of date within one session.
    q = select(models.ChatMessage).where(models.ChatMessage.project_id == project_id).order_by(models.ChatMessage.created_at)
    return list(db.scalars(q))


@router.get("/{project_id}/chat", response_model=list[schemas.ChatMessageOut])
def get_chat(project_id: str, db: Session = Depends(get_db)):
    _project(db, project_id)
    return _messages(db, project_id)


@router.post("/{project_id}/chat", response_model=list[schemas.ChatMessageOut])
def send_chat(project_id: str, body: schemas.ChatIn, db: Session = Depends(get_db)):
    """Send a message; returns the saved user message and Claude's reply."""
    p = _project(db, project_id)
    history = [(m.role, m.content) for m in _messages(db, p.id)]
    reply = ai.chat(p, history, body.content)  # raises before anything is saved if Claude fails
    user_msg = models.ChatMessage(project_id=p.id, role="user", content=body.content)
    db.add(user_msg)
    bot_msg = models.ChatMessage(project_id=p.id, role="assistant", content=reply or "(empty reply)")
    db.add(bot_msg)
    db.commit()
    return [user_msg, bot_msg]


@router.delete("/{project_id}/chat", status_code=204)
def clear_chat(project_id: str, db: Session = Depends(get_db)):
    _project(db, project_id)
    for m in _messages(db, project_id):
        db.delete(m)
    db.commit()


@router.post("/{project_id}/ai/tasks", response_model=schemas.AITasksOut)
def ai_tasks(project_id: str, db: Session = Depends(get_db)):
    """Claude reads the diagram and adds an ordered list of tasks."""
    p = _project(db, project_id)
    result = ai.suggest_tasks(p)
    by_name = {b.name.lower(): b.id for b in p.blocks}
    areas = {a.value for a in models.TaskArea}
    created = []
    for raw in result.get("tasks", []):
        title = str(raw.get("title", "")).strip()[:200]
        if not title:
            continue
        area = raw.get("area") if raw.get("area") in areas else "backend"
        t = models.Task(
            project_id=p.id,
            title=title,
            area=models.TaskArea(area),
            block_id=by_name.get(str(raw.get("block", "")).strip().lower()),
        )
        db.add(t)
        created.append(t)
    db.commit()
    for t in created:
        db.refresh(t)
    return {"tasks": created, "notes": result.get("notes", "")}
