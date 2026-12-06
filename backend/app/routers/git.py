"""The project's Git panel: create or link a repo, see its state, sync the architecture docs, pull/push."""
import os
import subprocess
import sys
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import gitops, schemas
from ..config import settings
from ..db import get_db
from ..spec import project_to_spec
from .projects import _project

router = APIRouter(prefix="/projects/{project_id}/git", tags=["git"])


def _path(p) -> str:
    if not p.local_path:
        raise HTTPException(400, "This project has no folder yet. Create or link a repo first.")
    return p.local_path


def _tasks_text(p) -> str:
    return "\n".join(f"- [{'x' if t.done else ' '}] ({t.area.value}) {t.title}" for t in p.tasks) or "(no tasks yet)"


def _fail(e: gitops.GitError):
    raise HTTPException(400, str(e))


@router.get("")
def git_status(project_id: str, db: Session = Depends(get_db)):
    p = _project(db, project_id)
    info = gitops.status(p.id, p.local_path)
    info["suggested_name"] = gitops.slug(p.name) or f"project-{p.id[:8]}"
    return info


@router.post("/init")
def git_init(project_id: str, body: schemas.GitInitIn, db: Session = Depends(get_db)):
    """New folder + git repo with README, CLAUDE.md and docs/ARCHITECTURE.md; optionally a GitHub repo."""
    p = _project(db, project_id)
    folder = Path(body.folder or Path(settings.workspace_dir) / body.repo_name).expanduser()
    if folder.exists() and any(folder.iterdir()):
        raise HTTPException(400, f"{folder} already exists and isn't empty. Use 'Link existing' for it.")
    folder.mkdir(parents=True, exist_ok=True)
    path = str(folder)
    p.local_path = path
    db.commit()
    try:
        gitops.run(p.id, ["git", "init", "-b", "main"], path)
        gitops.write_docs(path, project_to_spec(p), _tasks_text(p), p.name, None)
        gitops.run(p.id, ["git", "add", "-A"], path)
        gitops.run(p.id, ["git", "commit", "-m", "Start project from Architecture Canvas"], path)
        if body.create_github:
            p.repo_url = gitops.web_url(gitops.create_github_repo(p.id, path, body.repo_name, body.private))
            db.commit()
    except gitops.GitError as e:
        _fail(e)
    return gitops.status(p.id, path)


@router.post("/link")
def git_link(project_id: str, body: schemas.GitLinkIn, db: Session = Depends(get_db)):
    """Use an existing folder, or clone a repo into the workspace folder."""
    p = _project(db, project_id)
    if body.folder:
        folder = Path(body.folder).expanduser()
        if not folder.is_dir():
            raise HTTPException(400, f"Folder not found: {folder}")
        path = str(folder)
        if not gitops.is_repo(path):
            try:
                gitops.run(p.id, ["git", "init", "-b", "main"], path)
            except gitops.GitError as e:
                _fail(e)
    elif body.clone_url:
        name = body.clone_url.rstrip("/").split("/")[-1].removesuffix(".git") or f"project-{p.id[:8]}"
        target = Path(settings.workspace_dir) / name
        if target.exists():
            raise HTTPException(400, f"{target} already exists. Link it as a folder instead.")
        Path(settings.workspace_dir).mkdir(parents=True, exist_ok=True)
        try:
            gitops.run(p.id, ["git", "clone", body.clone_url, str(target)], settings.workspace_dir, timeout=300)
        except gitops.GitError as e:
            _fail(e)
        path = str(target)
    else:
        raise HTTPException(400, "Give a folder or a clone URL.")
    p.local_path = path
    info = gitops.status(p.id, path)
    if info["web_url"]:
        p.repo_url = info["web_url"]
    db.commit()
    return gitops.status(p.id, path)


@router.post("/github")
def git_create_github(project_id: str, body: schemas.GitHubCreateIn, db: Session = Depends(get_db)):
    """Create the GitHub repo for a local repo that has none yet (e.g. after the first try failed), then push."""
    p = _project(db, project_id)
    path = _path(p)
    if "origin" in gitops.run(p.id, ["git", "remote"], path, check=False).split():
        raise HTTPException(400, "This repo is already connected to a remote.")
    try:
        p.repo_url = gitops.web_url(gitops.create_github_repo(p.id, path, body.repo_name, body.private))
    except gitops.GitError as e:
        _fail(e)
    db.commit()
    return gitops.status(p.id, path)


@router.post("/remote")
def git_set_remote(project_id: str, body: schemas.GitLinkIn, db: Session = Depends(get_db)):
    """Connect the local repo to a GitHub repo you created on github.com, then push."""
    p = _project(db, project_id)
    path = _path(p)
    if not body.clone_url:
        raise HTTPException(400, "Give the repo URL.")
    try:
        has = gitops.run(p.id, ["git", "remote"], path, check=False).split()
        verb = "set-url" if "origin" in has else "add"
        gitops.run(p.id, ["git", "remote", verb, "origin", body.clone_url], path)
        gitops.run(p.id, ["git", "push", "-u", "origin", "HEAD"], path)
    except gitops.GitError as e:
        _fail(e)
    p.repo_url = gitops.web_url(body.clone_url) or body.clone_url
    db.commit()
    return gitops.status(p.id, path)


@router.post("/sync-docs")
def git_sync_docs(project_id: str, body: schemas.GitSyncIn, db: Session = Depends(get_db)):
    """Write the current diagram into CLAUDE.md + docs/ and commit (and push)."""
    p = _project(db, project_id)
    path = _path(p)
    try:
        written = gitops.write_docs(path, project_to_spec(p), _tasks_text(p), p.name, body.diagram_svg)
        gitops.run(p.id, ["git", "add", *written], path)
        if gitops.run(p.id, ["git", "diff", "--cached", "--quiet"], path, check=False) == "" and \
                gitops.LOG[p.id][-1]["code"] == 0:
            gitops.LOG[p.id].append({"cmd": "(nothing changed)", "out": "", "code": 0, "at": "", "ms": 0})
        else:
            gitops.run(p.id, ["git", "commit", "-m", "Update architecture docs from Architecture Canvas"], path)
            if body.push and gitops.run(p.id, ["git", "remote"], path, check=False).strip():
                gitops.run(p.id, ["git", "push"], path)
    except gitops.GitError as e:
        _fail(e)
    return gitops.status(p.id, path)


@router.post("/pull")
def git_pull(project_id: str, db: Session = Depends(get_db)):
    p = _project(db, project_id)
    try:
        gitops.run(p.id, ["git", "pull", "--ff-only"], _path(p))
    except gitops.GitError as e:
        _fail(e)
    return gitops.status(p.id, p.local_path)


@router.post("/push")
def git_push(project_id: str, db: Session = Depends(get_db)):
    p = _project(db, project_id)
    try:
        gitops.run(p.id, ["git", "push", "-u", "origin", "HEAD"], _path(p))
    except gitops.GitError as e:
        _fail(e)
    return gitops.status(p.id, p.local_path)


@router.post("/open")
def git_open(project_id: str, target: str = "folder", db: Session = Depends(get_db)):
    """Open the project folder in the file manager or in VS Code (this computer only)."""
    p = _project(db, project_id)
    path = _path(p)
    if not Path(path).is_dir():
        raise HTTPException(400, f"Folder not found: {path}")
    if target == "vscode":
        code = "code.cmd" if sys.platform == "win32" else "code"
        gitops.run(p.id, [code, path], path, check=False, timeout=20)
    elif sys.platform == "win32":
        os.startfile(path)  # noqa: S606 - opens Explorer on a folder the user linked
    else:
        subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", path])
    return {"ok": True}
