"""Checks the AI Draw route without calling Claude: ai.draw is replaced by a canned answer.

Run:  .venv\\Scripts\\python -m tests.test_ai_draw   (from the backend folder)
"""
import os

os.environ["DATABASE_URL"] = "sqlite:///./test_canvas.db"

from app import ai, models, schemas  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.routers import projects  # noqa: E402

FAKE = {
    "blocks": [
        {"key": "b1", "kind": "frontend", "name": "web", "description": "UI", "operations": ["show catalog"]},
        {"key": "b2", "kind": "api", "name": "public-api", "description": "REST", "operations": ["list items"]},
        {"key": "b3", "kind": "database", "name": "main-db", "tech": "PostgreSQL", "description": "data", "operations": []},
        {"key": "bad", "kind": "spaceship", "name": "ignored", "description": "", "operations": []},
    ],
    "edges": [
        {"from": "b1", "to": "b2", "label": "calls", "protocol": "REST"},
        {"from": "b2", "to": "b3", "label": "reads", "protocol": "SQL"},
        {"from": "b2", "to": "missing", "label": "dropped"},
    ],
    "notes": "test notes",
}


def main():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    ai.draw = lambda project, mode, instructions="": FAKE  # no API call
    db = SessionLocal()
    try:
        p = projects.create_project(schemas.ProjectIn(name="t", description="shop"), db)

        out = projects.ai_draw(p.id, schemas.AIDrawIn(mode="replace"), db)
        assert out["added_blocks"] == 3, out["added_blocks"]
        assert out["added_edges"] == 2, out["added_edges"]
        assert len(out["project"].blocks) == 3 and len(out["project"].edges) == 2
        assert out["notes"] == "test notes"

        # complete mode keeps existing blocks and adds the new ones below them
        out2 = projects.ai_draw(p.id, schemas.AIDrawIn(mode="complete"), db)
        assert len(out2["project"].blocks) == 6, len(out2["project"].blocks)
        first_max_y = max(b.y for b in out["project"].blocks)
        new_ys = sorted(b.y for b in out2["project"].blocks)[3:]
        assert min(new_ys) > first_max_y, (new_ys, first_max_y)

        # replace mode clears everything first, edges included
        out3 = projects.ai_draw(p.id, schemas.AIDrawIn(mode="replace"), db)
        assert len(out3["project"].blocks) == 3 and len(out3["project"].edges) == 2

        # deleting a block removes its edges (SQLite foreign keys are on)
        api_block = next(b for b in out3["project"].blocks if b.kind == models.BlockKind.api)
        projects.delete_block(p.id, api_block.id, db)
        db.expire_all()
        assert db.query(models.Edge).count() == 0

        print("AI Draw route: all checks passed")
    finally:
        db.close()
        engine.dispose()
        try:
            os.remove("test_canvas.db")
        except OSError:
            pass


if __name__ == "__main__":
    main()
