"""Checks the Claude sandbox end to end: Docker, the image, and the login inside the container.

Run from the backend folder:  .venv\\Scripts\\python -m app.tools.sandbox_check
(or VS Code: Terminal -> Run Task -> "Claude sandbox: check it works")
Only the one login secret goes into the container, by name; nothing is printed from .env.
"""
import os
import subprocess
import sys

from app import sandbox
from app.config import settings


def main() -> int:
    st = sandbox.status()
    print(f"Docker running:   {'yes' if st['docker'] else 'NO'}")
    print(f"Image built:      {'yes' if st['image_ready'] else 'NO'}  ({settings.claude_image})")
    print(f"Login for it:     {'yes' if st['auth_ready'] else 'NO'}  (CLAUDE_AUTH={settings.claude_auth})")
    if not st["ready"]:
        print(f"\nNot ready: {st['problem']}")
        return 1
    secrets = sandbox.auth_env()
    env = {k: v for k, v in os.environ.items() if k not in ("ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN")}
    env.update(secrets)
    args = [sandbox.docker_exe() or "docker", "run", "--rm", "-i", "--cap-drop", "ALL", "--security-opt", "no-new-privileges"]
    for name in secrets:
        args += ["--env", name]
    args += [settings.claude_image, "claude", "-p", "Reply with exactly: sandbox OK"]
    print("\nAsking Claude inside the container...")
    r = subprocess.run(args, env=env, input="", capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180)
    out = (r.stdout + r.stderr).strip()
    print(out[-1500:])
    ok = r.returncode == 0 and "sandbox OK" in out
    print("\nSandbox works." if ok else "\nSomething is wrong; see the output above.")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
