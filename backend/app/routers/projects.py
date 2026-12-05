from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import PlainTextResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import models, schemas
from ..db import get_db
from .. import ai
from ..spec import project_to_spec

router = APIRouter(prefix="/projects", tags=["projects"])


def _project(db: Session, project_id: str) -> models.Project:
    p = db.get(models.Project, project_id)
    if not p:
        raise HTTPException(404, "Project not found")
    return p


def _child(db: Session, model, child_id: str, project_id: str):
    obj = db.get(model, child_id)
    if not obj or obj.project_id != project_id:
        raise HTTPException(404, f"{model.__name__} not found")
    return obj


def _check_parent(db: Session, project_id: str, block_id: str | None, parent_id: str | None):
    """A block can sit inside a group block of the same project - never inside itself or its own child."""
    if parent_id is None:
        return
    parent = _child(db, models.Block, parent_id, project_id)
    if parent.kind not in models.GROUP_KINDS:
        raise HTTPException(400, "Blocks can only be placed inside a group (Docker host, cluster, network...).")
    cur = parent
    while cur is not None:
        if cur.id == block_id:
            raise HTTPException(400, "A group cannot be placed inside itself.")
        cur = db.get(models.Block, cur.parent_id) if cur.parent_id else None


# ---- projects ----
@router.get("", response_model=list[schemas.ProjectSummary])
def list_projects(db: Session = Depends(get_db)):
    return db.scalars(select(models.Project).order_by(models.Project.updated_at.desc())).all()


@router.post("", response_model=schemas.ProjectOut, status_code=201)
def create_project(body: schemas.ProjectIn, db: Session = Depends(get_db)):
    p = models.Project(**body.model_dump())
    db.add(p)
    db.commit()
    db.refresh(p)
    return p


@router.get("/{project_id}", response_model=schemas.ProjectOut)
def get_project(project_id: str, db: Session = Depends(get_db)):
    return _project(db, project_id)


@router.patch("/{project_id}", response_model=schemas.ProjectOut)
def update_project(project_id: str, body: schemas.ProjectPatch, db: Session = Depends(get_db)):
    p = _project(db, project_id)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(p, k, v)
    db.commit()
    db.refresh(p)
    return p


@router.delete("/{project_id}", status_code=204)
def delete_project(project_id: str, db: Session = Depends(get_db)):
    db.delete(_project(db, project_id))
    db.commit()


@router.get("/{project_id}/spec", response_class=PlainTextResponse)
def get_spec(project_id: str, db: Session = Depends(get_db)):
    return project_to_spec(_project(db, project_id))


# ---- blocks ----
@router.post("/{project_id}/blocks", response_model=schemas.BlockOut, status_code=201)
def add_block(project_id: str, body: schemas.BlockIn, db: Session = Depends(get_db)):
    _project(db, project_id)
    _check_parent(db, project_id, None, body.parent_id)
    b = models.Block(project_id=project_id, **body.model_dump())
    db.add(b)
    db.commit()
    db.refresh(b)
    return b


@router.patch("/{project_id}/blocks/{block_id}", response_model=schemas.BlockOut)
def update_block(project_id: str, block_id: str, body: schemas.BlockPatch, db: Session = Depends(get_db)):
    b = _child(db, models.Block, block_id, project_id)
    changes = body.model_dump(exclude_unset=True)
    if "parent_id" in changes:
        _check_parent(db, project_id, b.id, changes["parent_id"])
    for k, v in changes.items():
        setattr(b, k, v)
    db.commit()
    db.refresh(b)
    return b


@router.delete("/{project_id}/blocks/{block_id}", status_code=204)
def delete_block(project_id: str, block_id: str, db: Session = Depends(get_db)):
    db.delete(_child(db, models.Block, block_id, project_id))
    db.commit()


# ---- edges ----
@router.post("/{project_id}/edges", response_model=schemas.EdgeOut, status_code=201)
def add_edge(project_id: str, body: schemas.EdgeIn, db: Session = Depends(get_db)):
    _project(db, project_id)
    for bid in (body.source_id, body.target_id):
        _child(db, models.Block, bid, project_id)
    e = models.Edge(project_id=project_id, **body.model_dump())
    db.add(e)
    db.commit()
    db.refresh(e)
    return e


@router.patch("/{project_id}/edges/{edge_id}", response_model=schemas.EdgeOut)
def update_edge(project_id: str, edge_id: str, body: schemas.EdgePatch, db: Session = Depends(get_db)):
    e = _child(db, models.Edge, edge_id, project_id)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(e, k, v)
    db.commit()
    db.refresh(e)
    return e


@router.delete("/{project_id}/edges/{edge_id}", status_code=204)
def delete_edge(project_id: str, edge_id: str, db: Session = Depends(get_db)):
    db.delete(_child(db, models.Edge, edge_id, project_id))
    db.commit()


# ---- tasks ----
@router.post("/{project_id}/tasks", response_model=schemas.TaskOut, status_code=201)
def add_task(project_id: str, body: schemas.TaskIn, db: Session = Depends(get_db)):
    _project(db, project_id)
    if body.block_id:
        _child(db, models.Block, body.block_id, project_id)
    t = models.Task(project_id=project_id, **body.model_dump())
    db.add(t)
    db.commit()
    db.refresh(t)
    return t


@router.delete("/{project_id}/tasks/{task_id}", status_code=204)
def delete_task(project_id: str, task_id: str, db: Session = Depends(get_db)):
    db.delete(_child(db, models.Task, task_id, project_id))
    db.commit()


@router.patch("/{project_id}/tasks/{task_id}", response_model=schemas.TaskOut)
def update_task(project_id: str, task_id: str, body: schemas.TaskPatch, db: Session = Depends(get_db)):
    t = _child(db, models.Task, task_id, project_id)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(t, k, v)
    db.commit()
    db.refresh(t)
    return t


# ---- AI Draw ----
@router.post("/{project_id}/ai/draw", response_model=schemas.AIDrawOut)
def ai_draw(project_id: str, body: schemas.AIDrawIn, db: Session = Depends(get_db)):
    p = _project(db, project_id)
    result = ai.draw(p, body.mode, body.instructions)

    if body.mode == "replace":
        for e in list(p.edges):
            db.delete(e)
        db.flush()  # edges first, so the block delete below doesn't race the DB cascade
        for b in list(p.blocks):
            db.delete(b)
        db.flush()
        top = 0.0
    else:
        top = max((b.y for b in p.blocks), default=-ai.ROW_H) + ai.ROW_H * 1.5

    valid_kinds = {k.value for k in models.BlockKind} - models.GROUP_KINDS
    raw_blocks = [b for b in result.get("blocks", []) if b.get("kind") in valid_kinds and b.get("name")]
    positions = ai.layout([b["kind"] for b in raw_blocks], top=top)

    key_to_id: dict[str, str] = {b.id: b.id for b in p.blocks} if body.mode == "complete" else {}
    for raw, (x, y) in zip(raw_blocks, positions):
        blk = models.Block(
            project_id=p.id,
            kind=raw["kind"],
            instances=max(1, min(1000, int(raw.get("instances") or 1))),
            name=str(raw["name"])[:120],
            tech=(raw.get("tech") or None),
            description=raw.get("description", ""),
            operations=[str(o) for o in raw.get("operations", [])],
            x=x,
            y=y,
        )
        db.add(blk)
        db.flush()
        key_to_id[str(raw.get("key", blk.id))] = blk.id

    added_edges = 0
    seen = {(e.source_id, e.target_id) for e in p.edges} if body.mode == "complete" else set()
    for raw in result.get("edges", []):
        src, dst = key_to_id.get(str(raw.get("from"))), key_to_id.get(str(raw.get("to")))
        if not src or not dst or src == dst or (src, dst) in seen:
            continue
        seen.add((src, dst))
        db.add(models.Edge(
            project_id=p.id,
            source_id=src,
            target_id=dst,
            label=str(raw.get("label", ""))[:120],
            protocol=(raw.get("protocol") or None),
            description=raw.get("description", ""),
            kind=raw.get("kind") if raw.get("kind") in {k.value for k in models.EdgeKind} else "request",
        ))
        added_edges += 1

    db.commit()
    db.expire_all()
    return {
        "project": schemas.ProjectOut.model_validate(_project(db, project_id)),
        "notes": result.get("notes", ""),
        "added_blocks": len(raw_blocks),
        "added_edges": added_edges,
    }
