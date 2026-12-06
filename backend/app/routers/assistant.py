"""Claude as a teammate: the project chat and AI task suggestions."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import ai, chat_tools, models, schemas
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
    """Send a message; returns the saved user message and Claude's reply.

    If edits are allowed, Claude may change the diagram while answering. Everything (the edits
    and both messages) is committed together, so a failed answer leaves the diagram untouched.
    """
    p = _project(db, project_id)
    history = [(m.role, m.content) for m in _messages(db, p.id)]
    editor = chat_tools.Editor(db, p.id) if body.allow_edits else None
    try:
        reply = ai.chat(p, history, body.content, editor)
    except Exception:
        db.rollback()
        raise
    changes = editor.changes if editor else []
    user_msg = models.ChatMessage(project_id=p.id, role="user", content=body.content)
    db.add(user_msg)
    bot_msg = models.ChatMessage(
        project_id=p.id,
        role="assistant",
        content=reply or ("Done." if changes else "(empty reply)"),
        changes=changes or None,
        undo={"snapshot": editor.before, "tasks": editor.created_tasks} if changes else None,
    )
    db.add(bot_msg)
    db.commit()
    return [user_msg, bot_msg]


@router.post("/{project_id}/chat/{message_id}/undo", response_model=schemas.ProjectOut)
def undo_chat_edits(project_id: str, message_id: str, db: Session = Depends(get_db)):
    """Put the diagram back as it was before Claude's edits in this message.

    Only the most recent edit can be undone, so later changes are never thrown away silently.
    """
    _project(db, project_id)
    msg = db.get(models.ChatMessage, message_id)
    if not msg or msg.project_id != project_id or not msg.undoable:
        raise HTTPException(404, "Nothing to undo for this message")
    latest = [m for m in _messages(db, project_id) if m.undo is not None and not m.undone]
    if latest and latest[-1].id != msg.id:
        raise HTTPException(409, "Undo the newer change first")
    chat_tools.restore(db, project_id, msg.undo["snapshot"], msg.undo.get("tasks", []))
    msg.undone = True
    db.commit()
    db.expire_all()
    return _project(db, project_id)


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


# ---- specification document ----
def _latest_spec(db: Session, project_id: str, language: str) -> models.SpecDocument | None:
    q = (
        select(models.SpecDocument)
        .where(models.SpecDocument.project_id == project_id, models.SpecDocument.language == language)
        .order_by(models.SpecDocument.created_at.desc())
    )
    return db.scalars(q).first()


@router.get("/{project_id}/spec-doc", response_model=schemas.SpecDocOut)
def get_spec_doc(project_id: str, language: str = "he", db: Session = Depends(get_db)):
    """The last generated document in this language (404 if none yet)."""
    _project(db, project_id)
    doc = _latest_spec(db, project_id, language)
    if not doc:
        raise HTTPException(404, "No document yet")
    return doc


@router.post("/{project_id}/spec-doc", response_model=schemas.SpecDocOut)
def create_spec_doc(project_id: str, body: schemas.SpecDocIn, db: Session = Depends(get_db)):
    """Claude writes a specification document from the diagram. Replaces the previous one in that language."""
    p = _project(db, project_id)
    if not p.blocks:
        raise HTTPException(400, "Add some blocks to the diagram first.")
    content = ai.write_spec(p, body.language)
    old = _latest_spec(db, project_id, body.language)
    if old:
        db.delete(old)
    doc = models.SpecDocument(project_id=p.id, language=body.language, content=content)
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return doc


# ---- models ----
FALLBACK_MODELS = [
    {"id": "claude-opus-5-5", "name": "Claude Opus 5.5"},
    {"id": "claude-sonnet-5-5", "name": "Claude Sonnet 5.5"},
    {"id": "claude-haiku-5-5", "name": "Claude Haiku 5.5"},
]


models_router = APIRouter(prefix="/ai", tags=["assistant"])


@models_router.get("/models", response_model=list[schemas.ModelOption])
def list_models():
    """Models your API key can use (asks Anthropic); a built-in list when there is no key."""
    return ai.list_models() or FALLBACK_MODELS
