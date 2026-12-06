"""Run Claude Code inside a Docker container (the "sandbox") instead of directly on this computer.

Why: Claude Code edits files and runs commands. On the host it could, in theory, touch anything
your user can. In the container it only sees the project folder (bind-mounted at /workspace),
runs as a non-root user with no Linux capabilities, and has CPU, memory and process limits.
Because the blast radius is so small, a sandboxed run may use any shell command (not only the
short allow-list used on the host), so it can install packages and run the tests it writes.

Login: a container cannot open a browser, so for your Claude plan it uses a long-lived token
from `claude setup-token` (CLAUDE_CODE_OAUTH_TOKEN in .env). With CLAUDE_AUTH=api_key it uses
ANTHROPIC_API_KEY instead. Secrets are passed by name (-e NAME), so they never appear in the
command line or in the run log.

Not covered yet: network access is open (Claude needs the Anthropic API and package registries).
Limiting it would need an egress proxy with an allow-list.
"""
import os
import shutil
import subprocess

from .config import settings

WORKDIR = "/workspace"


def docker_exe() -> str | None:
    return shutil.which("docker")


def _docker(*args: str, timeout: int = 15) -> subprocess.CompletedProcess | None:
    exe = docker_exe()
    if not exe:
        return None
    try:
        return subprocess.run([exe, *args], capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        return None


def status() -> dict:
    """What the Build dialog shows: can runs use the sandbox right now, and if not, why."""
    info = {"default": settings.claude_sandbox == "docker", "image": settings.claude_image,
            "docker": False, "image_ready": False, "auth_ready": False, "ready": False, "problem": ""}
    r = _docker("version", "--format", "{{.Server.Version}}")
    info["docker"] = bool(r and r.returncode == 0)
    if info["docker"]:
        r = _docker("image", "inspect", settings.claude_image, "--format", "{{.Id}}")
        info["image_ready"] = bool(r and r.returncode == 0)
    info["auth_ready"] = bool(auth_env())
    if not info["docker"]:
        info["problem"] = "Docker is not running. Start Docker Desktop."
    elif not info["image_ready"]:
        info["problem"] = 'The sandbox image is not built yet. Run the task "Claude sandbox: build image".'
    elif not info["auth_ready"]:
        info["problem"] = ("No login for the container. Run `claude setup-token` in a terminal and put "
                           "CLAUDE_CODE_OAUTH_TOKEN=<token> in .env (or set CLAUDE_AUTH=api_key).")
    info["ready"] = not info["problem"]
    return info


def auth_env() -> dict[str, str]:
    """The one secret the container needs, by name. Empty when it is missing."""
    if settings.claude_auth == "api_key":
        return {"ANTHROPIC_API_KEY": settings.anthropic_api_key} if settings.anthropic_api_key else {}
    token = settings.claude_code_oauth_token or os.environ.get("CLAUDE_CODE_OAUTH_TOKEN", "")
    return {"CLAUDE_CODE_OAUTH_TOKEN": token} if token else {}


def container_name(run_id: str) -> str:
    return f"ac-run-{run_id}"


def docker_args(run_id: str, path: str, claude_args: list[str], secret_names: list[str]) -> list[str]:
    """`docker run ...` that starts Claude Code in the sandbox. claude_args start with "claude"."""
    args = [
        docker_exe() or "docker", "run", "--rm", "-i",
        "--name", container_name(run_id),
        "--mount", f"type=bind,source={path},target={WORKDIR}",
        "--workdir", WORKDIR,
        "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges",
        "--pids-limit", "512",
        "--cpus", str(settings.sandbox_cpus),
        "--memory", settings.sandbox_memory,
    ]
    if hasattr(os, "getuid"):
        # Linux/macOS: write files as you, not as the container's user. HOME must then be writable.
        args += ["--user", f"{os.getuid()}:{os.getgid()}", "--env", "HOME=/tmp"]
    for name in secret_names:
        args += ["--env", name]  # value comes from the environment of the docker command itself
    return [*args, settings.claude_image, *claude_args]


def kill(run_id: str) -> None:
    """Stop the container (killing the `docker run` client alone may leave it running)."""
    _docker("kill", container_name(run_id), timeout=30)
