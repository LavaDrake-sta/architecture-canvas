"""Git and GitHub operations for a project's folder on this computer.

Everything runs `git` (and `gh` when installed) as subprocesses with argument lists (no shell),
inside the project's folder. Each command and its output is recorded in an activity log that the
dashboard shows like a terminal.
"""
import json
import os
import re
import shutil
import subprocess
import time
import urllib.error
import urllib.request
from collections import defaultdict, deque
from pathlib import Path

from .config import settings

LOG: dict[str, deque] = defaultdict(lambda: deque(maxlen=200))  # project id -> recent commands
START, END = "<!-- architecture-canvas:start -->", "<!-- architecture-canvas:end -->"


class GitError(Exception):
    pass


FALLBACK_IDENTITY = {"GIT_AUTHOR_NAME": "Architecture Canvas", "GIT_AUTHOR_EMAIL": "canvas@localhost",
                     "GIT_COMMITTER_NAME": "Architecture Canvas", "GIT_COMMITTER_EMAIL": "canvas@localhost"}


def _git_identity(cwd: str | Path) -> dict[str, str]:
    """Fallback author for commits when git has no user.name/email (a fresh computer).

    git refuses to commit without one ("Author identity unknown"). We check inside the repo
    being committed (its own config, then global and system), and fill it in only when it is
    missing, so your own git identity always wins. Set it for real with
    `git config --global user.name "..."` and `git config --global user.email "..."`.
    """
    if "GIT_AUTHOR_EMAIL" in os.environ:
        return {}
    try:
        has = subprocess.run(["git", "config", "--get", "user.email"], cwd=str(cwd),
                             capture_output=True, text=True, timeout=10)
        return {} if has.stdout.strip() else FALLBACK_IDENTITY
    except (OSError, subprocess.TimeoutExpired):
        return {}


def run(project_id: str, args: list[str], cwd: str | Path, check: bool = True, timeout: int = 120) -> str:
    """Run a command, log it, return stdout. Raises GitError with the output when it fails."""
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0"}
    if args[:2] == ["git", "commit"]:
        env.update(_git_identity(cwd))
    started = time.time()
    try:
        p = subprocess.run(args, cwd=str(cwd), capture_output=True, text=True, timeout=timeout, env=env,
                           encoding="utf-8", errors="replace")
        out, code = (p.stdout + p.stderr).strip(), p.returncode
    except FileNotFoundError:
        out, code = f"{args[0]}: command not found", 127
    except subprocess.TimeoutExpired:
        out, code = f"timed out after {timeout}s", 124
    LOG[project_id].append({
        "cmd": " ".join(args), "out": out[-4000:], "code": code,
        "at": time.strftime("%H:%M:%S"), "ms": int((time.time() - started) * 1000),
    })
    if check and code != 0:
        raise GitError(out or f"{args[0]} failed ({code})")
    return out


def slug(name: str) -> str:
    s = re.sub(r"[^A-Za-z0-9._-]+", "-", name).strip("-.").lower()
    return s[:60]


def is_repo(path: str | None) -> bool:
    return bool(path) and (Path(path) / ".git").exists()


def web_url(remote: str) -> str | None:
    """https://github.com/owner/repo from an https or ssh remote."""
    m = re.match(r"(?:https://github\.com/|git@github\.com:)([^/]+/[^/]+?)(?:\.git)?$", remote.strip())
    return f"https://github.com/{m.group(1)}" if m else None


def status(project_id: str, path: str | None) -> dict:
    info = {
        "local_path": path, "exists": bool(path) and Path(path).exists(), "is_repo": is_repo(path),
        "branch": None, "remote_url": None, "web_url": None, "ahead": 0, "behind": 0,
        "changes": [], "commits": [], "gh": bool(shutil.which("gh")),
        "workspace_dir": settings.workspace_dir, "log": list(LOG[project_id]),
    }
    if not info["is_repo"]:
        return info
    q = lambda *a: run(project_id, ["git", *a], path, check=False)  # noqa: E731
    LOG_LEN = len(LOG[project_id])
    info["branch"] = q("rev-parse", "--abbrev-ref", "HEAD") or None
    remote = q("remote", "get-url", "origin")
    if remote and "error" not in remote.lower() and "fatal" not in remote.lower():
        info["remote_url"] = remote
        info["web_url"] = web_url(remote)
        counts = q("rev-list", "--left-right", "--count", "HEAD...@{upstream}")
        if re.fullmatch(r"\d+\s+\d+", counts):
            info["ahead"], info["behind"] = map(int, counts.split())
    info["changes"] = [l for l in q("status", "--porcelain").splitlines() if l.strip()][:50]
    fmt = "%h%x1f%s%x1f%an%x1f%ar"
    for line in q("log", f"--pretty=format:{fmt}", "-n", "15").splitlines():
        parts = line.split("\x1f")
        if len(parts) == 4:
            info["commits"].append({"hash": parts[0], "message": parts[1], "author": parts[2], "when": parts[3]})
    # status checks are noise in the activity log; keep only commands the user asked for
    while len(LOG[project_id]) > LOG_LEN:
        LOG[project_id].pop()
    info["log"] = list(LOG[project_id])
    return info


def write_docs(path: str, spec_text: str, tasks_text: str, project_name: str, svg: str | None) -> list[str]:
    """Write the architecture into the repo so Claude (Code or Desktop) knows the project.

    CLAUDE.md keeps anything the user wrote outside the managed block.
    """
    root = Path(path)
    (root / "docs").mkdir(exist_ok=True)
    written = []
    arch = root / "docs" / "ARCHITECTURE.md"
    arch.write_text(
        f"# {project_name} - architecture\n\n"
        "_Generated by Architecture Canvas from the diagram. Edit the diagram, then sync again._\n\n"
        + (f"![Architecture diagram](architecture.svg)\n\n" if svg else "")
        + spec_text + "\n## Tasks\n" + tasks_text + "\n",
        encoding="utf-8",
    )
    written.append("docs/ARCHITECTURE.md")
    if svg:
        (root / "docs" / "architecture.svg").write_text(svg, encoding="utf-8")
        written.append("docs/architecture.svg")

    block = (
        f"{START}\n"
        f"# {project_name}\n\n"
        "This project is designed in Architecture Canvas. The architecture below is generated from the diagram;\n"
        "follow it when writing code, and say so if something in the code should change the design.\n"
        "Full details: docs/ARCHITECTURE.md\n\n"
        f"{spec_text}\n## Open tasks\n{tasks_text}\n{END}"
    )
    claude = root / "CLAUDE.md"
    if claude.exists():
        old = claude.read_text(encoding="utf-8")
        if START in old and END in old:
            new = old[: old.index(START)] + block + old[old.index(END) + len(END):]
        else:
            new = block + "\n\n" + old
    else:
        new = block + "\n"
    claude.write_text(new, encoding="utf-8")
    written.append("CLAUDE.md")

    readme = root / "README.md"
    if not readme.exists():
        readme.write_text(f"# {project_name}\n\nArchitecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)\n", encoding="utf-8")
        written.append("README.md")
    gitignore = root / ".gitignore"
    if not gitignore.exists():
        gitignore.write_text(".env\nnode_modules/\n.venv/\n__pycache__/\n*.db\n", encoding="utf-8")
        written.append(".gitignore")
    return written


def create_github_repo(project_id: str, path: str, name: str, private: bool) -> str:
    """Create the GitHub repo and push. Uses the GitHub CLI if installed, else GITHUB_TOKEN."""
    if shutil.which("gh"):
        vis = "--private" if private else "--public"
        run(project_id, ["gh", "repo", "create", name, vis, "--source", ".", "--remote", "origin", "--push"], path)
        return run(project_id, ["git", "remote", "get-url", "origin"], path)
    if not settings.github_token:
        raise GitError("Can't create the GitHub repo: install the GitHub CLI (gh) and run 'gh auth login', "
                       "or set GITHUB_TOKEN. You can also create it on github.com and use 'Link remote'.")
    req = urllib.request.Request(
        "https://api.github.com/user/repos",
        data=json.dumps({"name": name, "private": private}).encode(),
        headers={"Authorization": f"Bearer {settings.github_token}", "Accept": "application/vnd.github+json",
                 "User-Agent": "architecture-canvas"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            clone_url = json.loads(r.read())["clone_url"]
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")[:300]
        LOG[project_id].append({"cmd": f"POST api.github.com/user/repos ({name})", "out": detail, "code": e.code,
                                "at": time.strftime("%H:%M:%S"), "ms": 0})
        hint = (" Your token is probably limited to one repo; create the repo on github.com and use 'Link remote', "
                "or install the GitHub CLI.") if e.code in (403, 404) else ""
        raise GitError(f"GitHub refused to create the repo ({e.code}).{hint}")
    LOG[project_id].append({"cmd": f"POST api.github.com/user/repos ({name})", "out": clone_url, "code": 0,
                            "at": time.strftime("%H:%M:%S"), "ms": 0})
    run(project_id, ["git", "remote", "add", "origin", clone_url], path)
    run(project_id, ["git", "push", "-u", "origin", "HEAD"], path)
    return clone_url
