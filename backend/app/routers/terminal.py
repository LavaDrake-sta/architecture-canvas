"""WebSocket endpoint for the in-browser terminal."""
from pathlib import Path

from fastapi import APIRouter, WebSocket

from .. import models, terminal
from ..config import settings
from ..db import SessionLocal

router = APIRouter(tags=["terminal"])


@router.websocket("/projects/{project_id}/terminal")
async def project_terminal(ws: WebSocket, project_id: str, cols: int = 100, rows: int = 24):
    # WebSockets skip CORS, so check the page that opened the socket: a shell must never be
    # reachable from another website the user happens to visit.
    origin = ws.headers.get("origin")
    if origin not in settings.cors_origins:
        await ws.close(code=4403)
        return
    with SessionLocal() as db:
        p = db.get(models.Project, project_id)
        folder = p.local_path if p and p.local_path and Path(p.local_path).is_dir() else None
    cwd = folder or settings.workspace_dir
    Path(cwd).mkdir(parents=True, exist_ok=True)
    await ws.accept()
    await terminal.bridge(ws, cwd, cols, rows)
