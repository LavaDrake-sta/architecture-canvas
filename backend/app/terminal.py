"""A real shell in the browser: one pseudo-terminal per WebSocket, opened in the project's folder.

Windows uses ConPTY through the pywinpty package; Linux/macOS use the standard pty module.
Output is read in a background thread and pushed to the browser; keystrokes and resizes come back
as small JSON messages.
"""
import asyncio
import os
import sys
import threading


def shell_env() -> dict:
    env = dict(os.environ)
    # Keep keys out of the shell: `claude` then uses your Claude login, not the API key.
    for k in ("ANTHROPIC_API_KEY", "GITHUB_TOKEN"):
        env.pop(k, None)
    env["TERM"] = "xterm-256color"
    return env


class Pty:
    """Minimal cross-platform pseudo-terminal: spawn, read (blocking), write, resize, close."""

    def __init__(self, cwd: str, cols: int, rows: int):
        if sys.platform == "win32":
            from winpty import PtyProcess  # pip install pywinpty

            self.proc = PtyProcess.spawn(["powershell.exe", "-NoLogo"], cwd=cwd, env=shell_env(), dimensions=(rows, cols))
            self.win = True
        else:
            import pty
            import subprocess

            self.master, slave = pty.openpty()
            self.proc = subprocess.Popen([os.environ.get("SHELL", "/bin/bash")], cwd=cwd, env=shell_env(),
                                         stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
            os.close(slave)
            self.win = False
            self.resize(cols, rows)

    def read(self) -> str:
        if self.win:
            return self.proc.read(4096)
        data = os.read(self.master, 4096)
        if not data:
            raise EOFError
        return data.decode("utf-8", errors="replace")

    def write(self, data: str):
        if self.win:
            self.proc.write(data)
        else:
            os.write(self.master, data.encode())

    def resize(self, cols: int, rows: int):
        if self.win:
            self.proc.setwinsize(rows, cols)
        else:
            import fcntl
            import struct
            import termios

            fcntl.ioctl(self.master, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

    def alive(self) -> bool:
        return self.proc.isalive() if self.win else self.proc.poll() is None

    def close(self):
        try:
            if self.win:
                self.proc.terminate(force=True)
            else:
                self.proc.kill()
                os.close(self.master)
        except Exception:  # noqa: BLE001 - already gone
            pass


async def bridge(ws, cwd: str, cols: int, rows: int):
    """Connect a WebSocket to a new shell until either side closes."""
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue = asyncio.Queue()
    try:
        pty = Pty(cwd, cols, rows)
    except Exception as e:  # noqa: BLE001
        await ws.send_text(f"\r\n\x1b[31mCould not start a terminal: {e}\x1b[0m\r\n"
                           "On Windows run the task '2. Backend: install' (it installs pywinpty).\r\n")
        await ws.close()
        return

    def reader():
        try:
            while True:
                data = pty.read()
                if data:
                    loop.call_soon_threadsafe(queue.put_nowait, data)
        except Exception:  # noqa: BLE001 - shell exited
            pass
        loop.call_soon_threadsafe(queue.put_nowait, None)

    threading.Thread(target=reader, daemon=True).start()

    async def pump_out():
        while True:
            data = await queue.get()
            if data is None:
                await ws.send_text("\r\n\x1b[90m[shell closed]\x1b[0m\r\n")
                await ws.close()
                return
            await ws.send_text(data)

    out_task = asyncio.create_task(pump_out())
    try:
        while True:
            msg = await ws.receive_json()
            if msg.get("type") == "input":
                pty.write(str(msg.get("data", "")))
            elif msg.get("type") == "resize":
                pty.resize(max(20, int(msg.get("cols", 80))), max(5, int(msg.get("rows", 24))))
    except Exception:  # noqa: BLE001 - browser closed the socket
        pass
    finally:
        out_task.cancel()
        pty.close()
