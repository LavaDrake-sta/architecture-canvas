"""Build with Claude: the whole run flow with a fake Claude Code (no API calls, no GitHub).

Run:  .venv\\Scripts\\python -m tests.test_runs   (from the backend folder)
"""
import os
import shutil
import sys
import tempfile
from pathlib import Path

os.environ["DATABASE_URL"] = "sqlite:///./test_runs.db"

from fastapi import HTTPException  # noqa: E402

from app import gitops, models, runner, sandbox, schemas  # noqa: E402
from app.config import settings  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.routers import git, projects, runs  # noqa: E402

FAKE = str(Path(__file__).with_name("fake_claude.py"))


def main():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    tmp = Path(tempfile.mkdtemp(prefix="canvas-runs-"))
    runner.claude_command = lambda: [sys.executable, FAKE]
    runner.start = runner.execute  # run in this thread so the test can check the result
    settings.claude_sandbox = "off"  # your .env may turn the sandbox on; these runs use the fake
    db = SessionLocal()
    try:
        p = projects.create_project(schemas.ProjectIn(name="Shop"), db)
        api = projects.add_block(p.id, schemas.BlockIn(kind="api", name="orders-api", tech="FastAPI"), db)
        t = projects.add_task(p.id, schemas.TaskIn(title="Create orders endpoint", block_id=api.id), db)
        git.git_init(p.id, schemas.GitInitIn(repo_name="shop", folder=str(tmp / "shop"), create_github=False), db)
        db.expire_all()

        out = runs.start_run(p.id, schemas.RunIn(block_ids=[api.id], task_id=t.id), db)
        db.expire_all()
        run = db.get(models.Run, out.id)
        assert run.status == "done", (run.status, run.log)
        assert run.branch.startswith("claude/") and run.base_branch == "main", run.branch
        assert run.files_changed == 1 and "hello.py" in run.report, (run.files_changed, run.report)
        assert run.report.startswith("Done:"), run.report
        assert "orders-api" in run.prompt and "Create orders endpoint" in run.prompt
        assert run.cost_usd == 0.01

        repo = str(tmp / "shop")
        assert gitops.run(p.id, ["git", "rev-parse", "--abbrev-ref", "HEAD"], repo) == "main"  # switched back
        assert not (tmp / "shop" / "hello.py").exists()  # Claude's work is on its branch, not main
        files = gitops.run(p.id, ["git", "show", "--name-only", "--pretty=format:", run.branch], repo)
        assert "hello.py" in files, files
        assert db.get(models.Task, t.id).branch == run.branch
        chat = db.query(models.ChatMessage).filter_by(project_id=p.id).all()
        assert chat and "Build with Claude" in chat[-1].content and "hello.py" in chat[-1].content

        # a dirty repo is refused, so Claude's work never mixes with the user's
        (tmp / "shop" / "notes.txt").write_text("mine", encoding="utf-8")
        out = runs.start_run(p.id, schemas.RunIn(), db)
        db.expire_all()
        run2 = db.get(models.Run, out.id)
        assert run2.status == "failed" and "uncommitted" in run2.log, run2.log
        assert (tmp / "shop" / "notes.txt").exists()
        (tmp / "shop" / "notes.txt").unlink()

        # ---- Docker sandbox ----
        # the real command: project folder mounted, no capabilities, secret passed by name only
        a = sandbox.docker_args("r1", str(tmp / "shop"), ["claude", "-p"], ["CLAUDE_CODE_OAUTH_TOKEN"])
        assert a[1:4] == ["run", "--rm", "-i"], a
        assert f"type=bind,source={tmp / 'shop'},target=/workspace" in a
        assert a[a.index("--cap-drop") + 1] == "ALL" and "no-new-privileges" in a
        assert a[a.index("--name") + 1] == "ac-run-r1"
        assert a[-3:] == [settings.claude_image, "claude", "-p"], a[-3:]
        assert "CLAUDE_CODE_OAUTH_TOKEN" in a and not any(x.startswith("CLAUDE_CODE_OAUTH_TOKEN=") for x in a)

        # not ready: refused before anything starts
        sandbox.status = lambda: {"ready": False, "problem": "Docker is not running."}
        try:
            runs.start_run(p.id, schemas.RunIn(sandbox=True), db)
            raise AssertionError("expected 400")
        except HTTPException as e:
            assert e.status_code == 400 and "Docker" in e.detail, e.detail

        # ready: the run goes through docker_args (the fake stands in for the container)
        seen = {}

        def fake_docker_args(run_id, path, claude_args, names):
            seen.update(path=path, args=claude_args, names=names)
            return [sys.executable, FAKE]

        sandbox.status = lambda: {"ready": True, "problem": ""}
        sandbox.auth_env = lambda: {"CLAUDE_CODE_OAUTH_TOKEN": "secret-token-123"}
        sandbox.docker_args = fake_docker_args
        sandbox.kill = lambda run_id: None
        out = runs.start_run(p.id, schemas.RunIn(sandbox=True), db)
        db.expire_all()
        run3 = db.get(models.Run, out.id)
        assert run3.status == "done" and run3.sandbox, (run3.status, run3.log)
        assert seen["path"] == str(tmp / "shop") and seen["names"] == ["CLAUDE_CODE_OAUTH_TOKEN"]
        assert seen["args"][0] == "claude" and "Bash" in seen["args"] and "--permission-mode" in seen["args"]
        assert "Sandbox:" in run3.log and "secret-token-123" not in run3.log
        print("Build with Claude: all checks passed")
    finally:
        db.close()
        engine.dispose()
        os.remove("test_runs.db")
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
