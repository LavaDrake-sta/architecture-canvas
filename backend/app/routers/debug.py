"""Error reporting while we experiment: one place (the backend terminal) shows what failed.

- Any unexpected exception in a request is printed with its full traceback, and the browser
  gets a short message saying which request failed (see `unexpected_error` in main.py).
- The page sends its own errors here (React crashes, failed requests), so they are printed in
  the same terminal, in order, next to the server's.
"""
import logging
from collections import deque
from datetime import datetime

from fastapi import APIRouter
from pydantic import BaseModel, Field

log = logging.getLogger("canvas")
router = APIRouter(prefix="/debug", tags=["debug"])

# The last errors from both sides, newest last (GET /debug/errors shows them).
RECENT: deque[dict] = deque(maxlen=100)


class ClientError(BaseModel):
    kind: str = Field(max_length=20)
    where: str = Field(max_length=300)
    message: str = Field(max_length=2000)
    detail: str = Field(default="", max_length=8000)


def remember(side: str, kind: str, where: str, message: str, detail: str = "") -> None:
    RECENT.append({"at": datetime.now().strftime("%H:%M:%S"), "side": side, "kind": kind,
                   "where": where, "message": message, "detail": detail})


@router.post("/client-error", status_code=204)
def client_error(body: ClientError):
    remember("browser", body.kind, body.where, body.message, body.detail)
    first = body.detail.strip().splitlines()[:6]
    log.error("BROWSER %s in %s: %s%s", body.kind, body.where, body.message,
              ("\n    " + "\n    ".join(first)) if first else "")


@router.get("/errors")
def recent_errors():
    """The last 100 errors from the server and the browser, newest first."""
    return list(reversed(RECENT))
