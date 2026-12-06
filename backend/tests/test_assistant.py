"""Checks the chat and AI task routes without calling Claude.

Run:  .venv\\Scripts\\python -m tests.test_assistant   (from the backend folder)
"""
import os

from fastapi import HTTPException

os.environ["DATABASE_URL"] = "sqlite:///./test_assistant.db"

from app import ai, models, schemas  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.routers import assistant, projects  # noqa: E402


def main():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    seen_history = []

    def fake_chat(project, history, text, editor=None):
        seen_history.append(list(history))
        return f"echo: {text}"

    ai.chat = fake_chat
    ai.suggest_tasks = lambda project: {
        "tasks": [
            {"title": "Create users table", "area": "backend", "block": "Users-DB"},
            {"title": "Add rate limiting", "area": "security", "block": ""},
            {"title": "Weird area", "area": "marketing"},
            {"title": "   ", "area": "backend"},
        ],
        "notes": "start with data",
    }
    db = SessionLocal()
    try:
        p = projects.create_project(schemas.ProjectIn(name="t"), db)
        blk = projects.add_block(p.id, schemas.BlockIn(kind="database", name="users-db"), db)

        out = assistant.send_chat(p.id, schemas.ChatIn(content="hi"), db)
        assert [m.role for m in out] == ["user", "assistant"] and out[1].content == "echo: hi"
        assistant.send_chat(p.id, schemas.ChatIn(content="second"), db)
        assert seen_history[1] == [("user", "hi"), ("assistant", "echo: hi")], seen_history[1]

        db.expire_all()
        msgs = assistant.get_chat(p.id, db)
        assert [m.content for m in msgs] == ["hi", "echo: hi", "second", "echo: second"], [m.content for m in msgs]

        res = assistant.ai_tasks(p.id, db)
        titles = [t.title for t in res["tasks"]]
        assert titles == ["Create users table", "Add rate limiting", "Weird area"], titles
        assert res["tasks"][0].block_id == blk.id  # block matched by name, case-insensitive
        assert res["tasks"][2].area == models.TaskArea.backend  # unknown area falls back
        assert res["notes"] == "start with data"

        # spec document: generated once per language, regenerating replaces it
        calls = []

        def fake_spec(project, language):
            calls.append(language)
            return {"title": f"Spec {len(calls)}", "summary": "s", "sections": [{"heading": "Intro", "level": 1}]}

        ai.write_spec = fake_spec
        try:
            assistant.get_spec_doc(p.id, "he", db)
            raise AssertionError("expected 404 before any document exists")
        except HTTPException as e:
            assert e.status_code == 404
        assistant.create_spec_doc(p.id, schemas.SpecDocIn(language="he"), db)
        assistant.create_spec_doc(p.id, schemas.SpecDocIn(language="he"), db)
        assistant.create_spec_doc(p.id, schemas.SpecDocIn(language="en"), db)
        assert assistant.get_spec_doc(p.id, "he", db).content["title"] == "Spec 2"
        assert assistant.get_spec_doc(p.id, "en", db).content["title"] == "Spec 3"
        assert db.query(models.SpecDocument).count() == 2

        assistant.clear_chat(p.id, db)
        db.expire_all()
        assert assistant.get_chat(p.id, db) == []
        print("Assistant routes: all checks passed")
    finally:
        db.close()
        engine.dispose()
        try:
            os.remove("test_assistant.db")
        except OSError:
            pass


if __name__ == "__main__":
    main()
