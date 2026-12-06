"""Build with Claude: Claude Code implements part of the diagram on a new branch of the project's repo.

Flow of one run (all in a background thread):
  1. the repo must be clean; remember the current branch and create  claude/<name>-<time>
  2. sync the diagram into CLAUDE.md / docs/ (so Claude Code reads the latest architecture)
  3. run  claude -p  (Claude Code, non-interactive) with a prompt built from the chosen blocks / task,
     streaming its JSON events into the run's log
  4. commit everything Claude changed, push the branch, open a pull request (GitHub CLI) or give a
     compare link, switch back to the original branch
  5. post Claude's report into the project chat

Claude Code runs on this computer with your own login (your Claude plan) unless CLAUDE_AUTH=api_key.
It may only edit files and run a short list of build/test commands (see ALLOWED_TOOLS).
"""
import json
import os
import re
import shutil
import subprocess
import threading
import time
from datetime import datetime, timezone

from . import gitops, models, sandbox
from .config import settings
from .db import SessionLocal
from .spec import project_to_spec

ALLOWED_TOOLS = [
    "Read", "Edit", "MultiEdit", "Write", "Glob", "Grep", "LS", "TodoWrite",
    "Bash(npm install *)", "Bash(npm ci *)", "Bash(npm run *)", "Bash(npm test *)", "Bash(npx tsc *)",
    "Bash(pip install *)", "Bash(python -m venv *)", "Bash(python -m pytest *)", "Bash(pytest *)",
    "Bash(git status *)", "Bash(git diff *)", "Bash(git log *)", "Bash(ls *)", "Bash(mkdir *)",
]

# In the Docker sandbox the container is the boundary, so any shell command is allowed.
SANDBOX_TOOLS = ["Read", "Edit", "MultiEdit", "Write", "Glob", "Grep", "LS", "TodoWrite", "Bash"]

PROCS: dict[str, subprocess.Popen] = {}  # run id -> running Claude Code process
SANDBOXED: set[str] = set()  # runs whose Claude Code is inside a container
CANCELLED: set[str] = set()
_lock = threading.Lock()


def claude_command() -> list[str]:
    """The Claude Code executable. Tests replace this function with a fake."""
    exe = shutil.which(settings.claude_cmd) or settings.claude_cmd
    return [exe]


def _now():
    return datetime.now(timezone.utc)


def build_prompt(project: models.Project, block_ids: list[str], task: models.Task | None, focus: str, instructions: str) -> tuple[str, str]:
    """Return (title, prompt) for Claude Code."""
    blocks = [b for b in project.blocks if b.id in set(block_ids)]
    if task:
        title = f"Task: {task.title}"
    elif blocks:
        title = "Build " + ", ".join(b.name for b in blocks[:4]) + ("..." if len(blocks) > 4 else "")
    else:
        title = f"Build {project.name}"
    job = []
    if blocks:
        job.append("Implement these components (from the diagram):\n\n" + project_to_spec(project, {b.id for b in blocks}))
    else:
        job.append("Implement the system described in CLAUDE.md, starting with the parts that everything else depends on.")
    if task:
        block = next((b for b in project.blocks if b.id == task.block_id), None)
        job.append(f"Task to complete: {task.title}" + (f" (component: {block.name})" if block else ""))
    if focus != "all":
        job.append(f"Focus on the {focus} side only.")
    if instructions.strip():
        job.append("Extra instructions from the user:\n" + instructions.strip())
    prompt = f"""You are working in the git repository of the system "{project.name}".
Its architecture was designed in Architecture Canvas and is described in CLAUDE.md and docs/ARCHITECTURE.md.
Read them first and follow that architecture.

YOUR JOB
{chr(10).join(job)}

RULES
- Work only inside this repository and keep your changes focused on the job.
- If the repository has no code yet, first create a sensible project structure for the whole system
  (following the architecture), then do the job.
- Add or update tests where it makes sense, and run them if you can.
- Do not commit, push, merge or switch branches: Architecture Canvas does that after you finish.
- Never write secrets into files. Use environment variables and add them to a .env.example.

When you are done, end your answer with this report, filled in:
## Report
Done: <what you built, briefly>
Not done: <what is left, or "nothing">
Problems: <errors, blockers or risks, or "none">
Next steps: <1-3 suggestions>
"""
    return title[:200], prompt


class _Log:
    """Collects log lines for a run and saves them to the database every couple of seconds."""

    def __init__(self, db, run):
        self.db, self.run, self.lines, self.saved_at = db, run, [], 0.0

    def __call__(self, line: str, force: bool = False):
        self.lines.append(f"{time.strftime('%H:%M:%S')}  {line}")
        if force or time.time() - self.saved_at > 2:
            self.flush()

    def flush(self):
        self.run.log = "\n".join(self.lines[-2000:])
        self.db.commit()
        self.saved_at = time.time()


def _describe_event(ev: dict) -> list[str]:
    """Turn one Claude Code stream-json event into short readable log lines."""
    out = []
    if ev.get("type") == "assistant":
        for part in ev.get("message", {}).get("content", []):
            if part.get("type") == "text" and part.get("text", "").strip():
                text = part["text"].strip()
                out.append("💬 " + (text if len(text) < 400 else text[:400] + " …"))
            elif part.get("type") == "tool_use":
                inp = part.get("input", {})
                target = inp.get("file_path") or inp.get("path") or inp.get("pattern") or inp.get("command") or ""
                out.append(f"🛠 {part.get('name')} {str(target)[:160]}")
    elif ev.get("type") == "user":
        for part in ev.get("message", {}).get("content", []):
            if isinstance(part, dict) and part.get("type") == "tool_result" and part.get("is_error"):
                content = part.get("content")
                text = content if isinstance(content, str) else json.dumps(content)[:300]
                out.append("⚠ " + text[:300])
    elif ev.get("type") == "system" and ev.get("subtype") == "init":
        out.append(f"Claude Code started (model: {ev.get('model', '?')})")
    return out


def start(run_id: str) -> None:
    threading.Thread(target=execute, args=(run_id,), daemon=True).start()


def cancel(run_id: str) -> bool:
    CANCELLED.add(run_id)
    proc = PROCS.get(run_id)
    if run_id in SANDBOXED:
        sandbox.kill(run_id)
    if proc and proc.poll() is None:
        proc.kill()
        return True
    return False


def execute(run_id: str) -> None:
    db = SessionLocal()
    run = db.get(models.Run, run_id)
    project = db.get(models.Project, run.project_id)
    log = _Log(db, run)
    path = project.local_path
    base = None
    g = lambda *a, check=True, timeout=120: gitops.run(project.id, ["git", *a], path, check=check, timeout=timeout)  # noqa: E731
    try:
        with _lock:
            busy = db.query(models.Run).filter(models.Run.project_id == project.id, models.Run.status == "running").count()
            if busy:
                raise RuntimeError("Another Claude run is already working on this project.")
            run.status = "running"
            db.commit()

        if not path or not gitops.is_repo(path):
            raise RuntimeError("This project has no git repo yet. Create or link one in the Git tab.")
        if g("status", "--porcelain").strip():
            raise RuntimeError("The repo has uncommitted changes. Commit or stash them first, so Claude's work stays separate.")

        base = g("rev-parse", "--abbrev-ref", "HEAD")
        has_remote = bool(g("remote", check=False).strip())
        if has_remote:
            log("Pulling latest changes...")
            g("pull", "--ff-only", check=False, timeout=180)
        slug = gitops.slug(run.title)[:40] or "work"
        run.branch = f"claude/{slug}-{time.strftime('%m%d-%H%M')}"
        run.base_branch = base
        g("checkout", "-b", run.branch)
        log(f"On new branch {run.branch} (from {base})", force=True)

        tasks = "\n".join(f"- [{'x' if t.done else ' '}] ({t.area.value}) {t.title}" for t in project.tasks) or "(no tasks yet)"
        written = gitops.write_docs(path, project_to_spec(project), tasks, project.name, None)
        g("add", *written)
        if g("diff", "--cached", "--name-only").strip():
            g("commit", "-m", "Sync architecture docs from Architecture Canvas")
            log("Updated CLAUDE.md and docs/ARCHITECTURE.md from the diagram")

        # ---- Claude Code ----
        flags = ["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits"]
        if project.default_model.startswith("claude-") and any(c.isdigit() for c in project.default_model):
            flags += ["--model", project.default_model]
        env = dict(os.environ)
        cwd = path  # for the sandbox it doesn't matter: the container gets the folder as /workspace
        if run.sandbox:
            secrets = sandbox.auth_env()
            if not secrets:
                raise RuntimeError(sandbox.status()["problem"] or "No login for the sandbox container.")
            env.pop("ANTHROPIC_API_KEY", None)
            env.update(secrets)  # handed to the container by name only (see sandbox.docker_args)
            args = sandbox.docker_args(run.id, path, ["claude", *flags, "--allowedTools", *SANDBOX_TOOLS], list(secrets))
            SANDBOXED.add(run.id)
            log(f"Sandbox: Docker container {sandbox.container_name(run.id)} ({settings.claude_image}). "
                f"It sees only this project folder; any shell command is allowed inside it.", force=True)
            log("Claude Code auth: " + ("API key" if "ANTHROPIC_API_KEY" in secrets else "your Claude plan (setup-token)"))
        else:
            if settings.claude_auth == "api_key" and settings.anthropic_api_key:
                env["ANTHROPIC_API_KEY"] = settings.anthropic_api_key
                log("Claude Code auth: API key")
            else:
                env.pop("ANTHROPIC_API_KEY", None)  # otherwise Claude Code would bill the API key instead of your plan
                log("Claude Code auth: your Claude login (plan)")
            args = [*claude_command(), *flags, "--allowedTools", *ALLOWED_TOOLS]
            log("Running on this computer with a short list of allowed commands (no sandbox).")
        log("Starting Claude Code...", force=True)
        proc = subprocess.Popen(args, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
        PROCS[run.id] = proc
        proc.stdin.write(run.prompt)
        proc.stdin.close()
        deadline = time.time() + settings.run_timeout_min * 60
        result_text, is_error = "", False
        for line in proc.stdout:
            if time.time() > deadline:
                if run.sandbox:
                    sandbox.kill(run.id)
                proc.kill()
                raise RuntimeError(f"Claude Code took longer than {settings.run_timeout_min} minutes and was stopped.")
            line = line.strip()
            if not line:
                continue
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                log(line[:300])
                continue
            for text in _describe_event(ev):
                log(text)
            if ev.get("type") == "result":
                result_text = ev.get("result") or ""
                is_error = bool(ev.get("is_error"))
                run.cost_usd = ev.get("total_cost_usd")
        code = proc.wait()
        PROCS.pop(run.id, None)
        SANDBOXED.discard(run.id)
        if run.id in CANCELLED:
            run.status = "cancelled"
            raise RuntimeError("Cancelled. Claude's unfinished changes were thrown away.")
        if code != 0 and not result_text:
            raise RuntimeError(f"Claude Code stopped with exit code {code}. See the log above.")
        m = re.search(r"##\s*Report\b(.*)", result_text, re.S)
        run.report = (m.group(1).strip() if m else result_text.strip())[:6000]
        if is_error:
            log("Claude Code reported an error.", force=True)

        # ---- commit, push, PR ----
        g("add", "-A")
        changed = [l for l in g("diff", "--cached", "--name-only").splitlines() if l.strip()]
        run.files_changed = len(changed)
        if changed:
            g("commit", "-m", f"{run.title}\n\nBuilt by Claude Code from Architecture Canvas.\n\n{run.report[:3000]}")
            log(f"Committed {len(changed)} changed file(s)")
            if has_remote:
                g("push", "-u", "origin", run.branch, timeout=300)
                log("Pushed the branch to GitHub")
                web = gitops.web_url(g("remote", "get-url", "origin"))
                pr = None
                if shutil.which("gh"):
                    out = gitops.run(project.id, ["gh", "pr", "create", "--base", base, "--head", run.branch,
                                                  "--title", run.title, "--body", f"Built by Claude Code from Architecture Canvas.\n\n## Report\n{run.report}"],
                                     path, check=False, timeout=120)
                    pr = next((w for w in out.split() if w.startswith("https://github.com/") and "/pull/" in w), None)
                run.pr_url = pr or (f"{web}/compare/{base}...{run.branch}?expand=1" if web else None)
                if run.pr_url:
                    log(("Pull request: " if pr else "Open a pull request: ") + run.pr_url)
        else:
            log("Claude didn't change any files.")
        run.status = "failed" if is_error else "done"
        log("Finished.", force=True)
    except Exception as e:  # noqa: BLE001 - every failure is reported in the run's log
        if run.status != "cancelled":
            run.status = "failed"
        log(f"✖ {e}", force=True)
    finally:
        PROCS.pop(run.id, None)
        if base and path and run.branch and run.status in ("failed", "cancelled"):
            if run.status == "failed":
                # keep half-done work on Claude's branch instead of losing it
                gitops.run(project.id, ["git", "add", "-A"], path, check=False)
                gitops.run(project.id, ["git", "commit", "-m", f"WIP: {run.title} (run failed)"], path, check=False)
            else:
                # cancelled: throw away what Claude wrote, so the working copy is clean again
                gitops.run(project.id, ["git", "reset", "--hard"], path, check=False)
                gitops.run(project.id, ["git", "clean", "-fd"], path, check=False)
        if base and path:
            gitops.run(project.id, ["git", "checkout", base], path, check=False)
        run.finished_at = _now()
        if run.task_id and run.branch:
            task = db.get(models.Task, run.task_id)
            if task:
                task.branch = run.branch
        _post_to_chat(db, project, run)
        log.flush()
        db.close()


def _post_to_chat(db, project, run) -> None:
    """Claude's report goes into the project chat, so the conversation shows what was built."""
    icon = {"done": "✅", "failed": "❌", "cancelled": "⏹"}.get(run.status, "•")
    lines = [f"{icon} **Build with Claude: {run.title}** ({run.status})"]
    if run.branch:
        lines.append(f"Branch: {run.branch}" + (f" · {run.files_changed} file(s) changed" if run.files_changed else ""))
    if run.pr_url:
        lines.append(f"Pull request: {run.pr_url}")
    if run.report:
        lines.append("\n" + run.report)
    elif run.status != "done":
        last = (run.log or "").splitlines()[-1:] or [""]
        lines.append(last[0])
    db.add(models.ChatMessage(project_id=project.id, role="assistant", content="\n".join(lines)))
