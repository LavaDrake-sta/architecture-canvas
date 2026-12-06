"""Checks that Claude can edit the diagram from the chat, and that Undo puts it back.

Claude is replaced by a fake that calls the editing tools directly (no API calls, no cost).
Run:  .venv\\Scripts\\python -m tests.test_chat_edits   (from the backend folder)
"""
import os

from fastapi import HTTPException

os.environ["DATABASE_URL"] = "sqlite:///./test_chat_edits.db"

from app import ai, models, schemas  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.routers import assistant, projects  # noqa: E402


def main():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    script: list[tuple[str, dict]] = []
    results: list[str] = []

    def fake_chat(project, history, text, editor=None):
        if editor:
            for name, args in script:
                results.append(editor.run(name, args))
        return "ok"

    ai.chat = fake_chat
    db = SessionLocal()
    try:
        p = projects.create_project(schemas.ProjectIn(name="t"), db)
        api = projects.add_block(p.id, schemas.BlockIn(kind="api", name="API"), db)
        projects.add_block(p.id, schemas.BlockIn(kind="database", name="Orders DB"), db)
        task = projects.add_task(p.id, schemas.TaskIn(title="existing", area="backend", block_id=api.id), db)

        # 1. a question with edits turned off: nothing changes
        script[:] = [("add_block", {"name": "Cache", "kind": "cache"})]
        out = assistant.send_chat(p.id, schemas.ChatIn(content="just asking", allow_edits=False), db)
        assert out[1].changes is None and not out[1].undoable
        db.expire_all()
        assert len(projects.get_project(p.id, db).blocks) == 2

        # 2. Claude edits: add a box, a block inside it, connect, rename, a task, and two bad calls
        results.clear()
        script[:] = [
            ("add_block", {"name": "Docker host", "kind": "group_docker"}),
            ("add_block", {"name": "Cache", "kind": "cache", "tech": "Redis", "inside": "Docker host"}),
            ("connect", {"from": "api", "to": "Cache", "label": "reads sessions", "protocol": "RESP", "kind": "data"}),
            ("update_block", {"name": "Orders DB", "new_name": "Orders", "tech": "PostgreSQL", "instances": 2}),
            ("add_task", {"title": "Set up Redis", "area": "infra", "block": "Cache"}),
            ("connect", {"from": "API", "to": "Nope"}),                    # unknown block
            ("add_block", {"name": "X", "kind": "cache", "inside": "API"}),  # API is not a box
        ]
        out = assistant.send_chat(p.id, schemas.ChatIn(content="add a redis cache"), db)
        bot = out[1]
        assert len(bot.changes) == 5 and bot.undoable, bot.changes
        assert results[5].startswith("Error: no block named 'Nope'"), results[5]
        assert results[6].startswith("Error:") and "not a box" in results[6], results[6]
        db.expire_all()
        proj = projects.get_project(p.id, db)
        by = {b.name: b for b in proj.blocks}
        assert set(by) == {"API", "Orders", "Docker host", "Cache"}, set(by)
        assert by["Cache"].parent_id == by["Docker host"].id and by["Cache"].tech == "Redis"
        assert by["Orders"].instances == 2 and by["Orders"].tech == "PostgreSQL"
        assert len(proj.edges) == 1 and proj.edges[0].label == "reads sessions" and proj.edges[0].kind == "data"
        assert len(proj.tasks) == 2

        # 3. delete the box: the block inside stays, at the same place on the canvas
        box = by["Docker host"]
        cache_abs = (box.x + by["Cache"].x, box.y + by["Cache"].y)
        script[:] = [("delete_block", {"name": "Docker host"}), ("delete_block", {"name": "api"})]
        out2 = assistant.send_chat(p.id, schemas.ChatIn(content="remove the box and the API"), db)
        db.expire_all()
        proj = projects.get_project(p.id, db)
        cache = next(b for b in proj.blocks if b.name == "Cache")
        assert cache.parent_id is None and (cache.x, cache.y) == cache_abs
        assert {b.name for b in proj.blocks} == {"Orders", "Cache"} and proj.edges == []
        assert db.get(models.Task, task.id).block_id is None  # its block is gone

        # 4. only the newest edit can be undone
        try:
            assistant.undo_chat_edits(p.id, bot.id, db)
            raise AssertionError("expected 409")
        except HTTPException as e:
            assert e.status_code == 409
        assistant.undo_chat_edits(p.id, out2[1].id, db)
        proj = projects.get_project(p.id, db)
        assert {b.name for b in proj.blocks} == {"API", "Orders", "Docker host", "Cache"}
        assert next(b for b in proj.blocks if b.name == "Cache").parent_id is not None
        assert len(proj.edges) == 1
        assert db.get(models.Task, task.id).block_id == api.id  # link restored

        # 5. now the first edit can be undone: back to the start, Claude's task removed
        assistant.undo_chat_edits(p.id, bot.id, db)
        proj = projects.get_project(p.id, db)
        assert {b.name for b in proj.blocks} == {"API", "Orders DB"}, {b.name for b in proj.blocks}
        assert proj.edges == [] and [t.title for t in proj.tasks] == ["existing"]
        msgs = assistant.get_chat(p.id, db)
        assert not any(m.undoable for m in msgs)
        try:
            assistant.undo_chat_edits(p.id, bot.id, db)
            raise AssertionError("expected 404")
        except HTTPException as e:
            assert e.status_code == 404
        print("Chat edits and undo: all checks passed")
    finally:
        db.close()
        engine.dispose()
        try:
            os.remove("test_chat_edits.db")
        except OSError:
            pass


if __name__ == "__main__":
    main()
