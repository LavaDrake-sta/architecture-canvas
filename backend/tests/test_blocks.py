"""Groups (blocks inside blocks), instances, connection kinds and the add-missing-columns step.

Run:  .venv\\Scripts\\python -m tests.test_blocks   (from the backend folder)
"""
import os
import sqlite3

os.environ["DATABASE_URL"] = "sqlite:///./test_blocks.db"

from fastapi import HTTPException  # noqa: E402

from app import schemas  # noqa: E402
from app.db import Base, SessionLocal, add_missing_columns, engine  # noqa: E402
from app.routers import projects  # noqa: E402


def expect_400(fn):
    try:
        fn()
    except HTTPException as e:
        assert e.status_code == 400, e.status_code
        return
    raise AssertionError("expected HTTP 400")


def main():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    db = SessionLocal()
    try:
        p = projects.create_project(schemas.ProjectIn(name="t"), db)
        add = lambda **kw: projects.add_block(p.id, schemas.BlockIn(**kw), db)  # noqa: E731
        vpc = add(kind="group_network", name="vpc", width=800, height=500)
        docker = add(kind="group_docker", name="docker-host", parent_id=vpc.id, width=400, height=300)
        api = add(kind="api", name="api", parent_id=docker.id, instances=3)
        db_block = add(kind="database", name="db")
        assert api.parent_id == docker.id and api.instances == 3 and api.kind == "api"

        # only groups can hold blocks, and never in a loop
        expect_400(lambda: add(kind="cache", name="c", parent_id=db_block.id))
        expect_400(lambda: projects.update_block(p.id, vpc.id, schemas.BlockPatch(parent_id=docker.id), db))
        expect_400(lambda: projects.update_block(p.id, vpc.id, schemas.BlockPatch(parent_id=vpc.id), db))

        # move out of the group
        moved = projects.update_block(p.id, api.id, schemas.BlockPatch(parent_id=None, x=10, y=20), db)
        assert moved.parent_id is None

        # connection kinds
        e = projects.add_edge(p.id, schemas.EdgeIn(source_id=api.id, target_id=db_block.id, kind="data"), db)
        assert e.kind == "data"
        e = projects.update_edge(p.id, e.id, schemas.EdgePatch(kind="event", label="order created"), db)
        assert e.kind == "event" and e.label == "order created"
        expect_422 = False
        try:
            schemas.EdgePatch(kind="teleport")
        except Exception:
            expect_422 = True
        assert expect_422, "unknown connection kind must be rejected"

        # deleting a group keeps its children (they just leave the group)
        projects.update_block(p.id, api.id, schemas.BlockPatch(parent_id=docker.id), db)
        projects.delete_block(p.id, docker.id, db)
        db.expire_all()
        assert projects.get_project(p.id, db).blocks and db.get(type(api), api.id).parent_id is None
    finally:
        db.close()
        engine.dispose()

    # an "old" database without the new columns gets them added on startup
    con = sqlite3.connect("test_blocks.db")
    con.execute("CREATE TABLE old_blocks_probe (id TEXT)")
    con.execute("ALTER TABLE edges RENAME TO edges_tmp")
    con.execute("CREATE TABLE edges AS SELECT id, project_id, source_id, target_id, label, description, protocol FROM edges_tmp")
    con.execute("DROP TABLE edges_tmp")
    con.commit()
    con.close()
    added = add_missing_columns()
    assert "edges.kind" in added, added
    con = sqlite3.connect("test_blocks.db")
    kinds = {r[0] for r in con.execute("SELECT kind FROM edges")}
    con.close()
    assert kinds == {"request"}, kinds  # existing rows got the default

    engine.dispose()
    os.remove("test_blocks.db")
    print("Blocks, groups and migrations: all checks passed")


if __name__ == "__main__":
    main()
