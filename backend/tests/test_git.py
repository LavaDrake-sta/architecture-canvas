"""Git panel: create a project repo (no GitHub), keep CLAUDE.md in sync with the diagram.

Run:  .venv\\Scripts\\python -m tests.test_git   (from the backend folder)
"""
import os
import shutil
import tempfile
from pathlib import Path

os.environ["DATABASE_URL"] = "sqlite:///./test_git.db"

from app import schemas  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.routers import git, projects  # noqa: E402


def main():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    tmp = Path(tempfile.mkdtemp(prefix="canvas-git-"))
    db = SessionLocal()
    try:
        p = projects.create_project(schemas.ProjectIn(name="Shop", description="An online shop"), db)
        projects.add_block(p.id, schemas.BlockIn(kind="database", name="orders-db", tech="PostgreSQL"), db)

        st = git.git_init(p.id, schemas.GitInitIn(repo_name="shop", folder=str(tmp / "shop"), create_github=False), db)
        assert st["is_repo"] and st["branch"] == "main", st
        assert len(st["commits"]) == 1, st["commits"]
        claude = (tmp / "shop" / "CLAUDE.md").read_text(encoding="utf-8")
        assert "orders-db" in claude and "architecture-canvas:start" in claude
        assert (tmp / "shop" / "docs" / "ARCHITECTURE.md").exists()

        # the user's own notes in CLAUDE.md survive a sync
        (tmp / "shop" / "CLAUDE.md").write_text(claude + "\nMy own rule: use type hints.\n", encoding="utf-8")
        projects.add_block(p.id, schemas.BlockIn(kind="cache", name="cache", tech="Redis"), db)
        db.expire_all()
        st = git.git_sync_docs(p.id, schemas.GitSyncIn(diagram_svg="<svg/>", push=False), db)
        claude = (tmp / "shop" / "CLAUDE.md").read_text(encoding="utf-8")
        assert "My own rule" in claude and "cache" in claude, claude
        assert (tmp / "shop" / "docs" / "architecture.svg").exists()
        assert len(st["commits"]) == 2, st["commits"]

        # nothing changed -> no new commit
        st = git.git_sync_docs(p.id, schemas.GitSyncIn(diagram_svg="<svg/>", push=False), db)
        assert len(st["commits"]) == 2, st["commits"]
        assert any(e["cmd"].startswith("git commit") for e in st["log"])

        # linking an existing folder works too
        p2 = projects.create_project(schemas.ProjectIn(name="Other"), db)
        st = git.git_link(p2.id, schemas.GitLinkIn(folder=str(tmp / "shop")), db)
        assert st["is_repo"] and st["local_path"] == str(tmp / "shop")
        print("Git panel: all checks passed")
    finally:
        db.close()
        engine.dispose()
        os.remove("test_git.db")
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
