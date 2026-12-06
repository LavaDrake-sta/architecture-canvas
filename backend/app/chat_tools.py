"""Lets Claude change the diagram from the chat.

Claude calls tools such as add_block or connect while it answers. Each call runs here
against the database (flush only - the chat route commits once at the end, so a failed
answer changes nothing). Before the first change we keep a snapshot of the diagram,
which the Undo button in the chat restores.
"""
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import models

BLOCK_KINDS = sorted(k.value for k in models.BlockKind)
EDGE_KINDS = [k.value for k in models.EdgeKind]
AREAS = [a.value for a in models.TaskArea]
BLOCK_W, BLOCK_H = 190, 90  # roughly how big a block is on the canvas
GROUP_W, GROUP_H = 440, 280
ROW_H = 190

_block_fields = {
    "description": {"type": "string", "description": "What this component does."},
    "tech": {"type": "string", "description": "Technology, e.g. PostgreSQL, FastAPI, Redis."},
    "operations": {"type": "array", "items": {"type": "string"}, "description": "Main operations, one short line each."},
    "instances": {"type": "integer", "minimum": 1, "description": "How many copies run (e.g. 3 servers)."},
    "inside": {"type": "string", "description": "Name of a box (group_* block) to put it in. Empty string = not in any box."},
}
_edge_fields = {
    "label": {"type": "string", "description": "Short role of the connection, e.g. 'places order'."},
    "protocol": {"type": "string", "description": "e.g. REST, gRPC, SQL, WebSocket, AMQP."},
    "kind": {"type": "string", "enum": EDGE_KINDS},
    "description": {"type": "string"},
}

TOOLS = [
    {
        "name": "add_block",
        "description": "Add a component to the diagram. Kinds starting with 'group' are boxes (Docker host, Kubernetes, network, server) that hold other blocks.",
        "input_schema": {
            "type": "object",
            "properties": {"name": {"type": "string"}, "kind": {"type": "string", "enum": BLOCK_KINDS}, **_block_fields},
            "required": ["name", "kind"],
        },
    },
    {
        "name": "update_block",
        "description": "Change an existing block, found by its current name. Only the fields you pass change.",
        "input_schema": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "Current name of the block."},
                "new_name": {"type": "string"},
                "kind": {"type": "string", "enum": BLOCK_KINDS},
                **_block_fields,
            },
            "required": ["name"],
        },
    },
    {
        "name": "delete_block",
        "description": "Remove a block and its connections. Blocks inside a deleted box stay on the canvas.",
        "input_schema": {"type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"]},
    },
    {
        "name": "connect",
        "description": "Add a connection from one block to another.",
        "input_schema": {
            "type": "object",
            "properties": {"from": {"type": "string"}, "to": {"type": "string"}, **_edge_fields},
            "required": ["from", "to"],
        },
    },
    {
        "name": "update_connection",
        "description": "Change the connection between two blocks. Only the fields you pass change.",
        "input_schema": {
            "type": "object",
            "properties": {"from": {"type": "string"}, "to": {"type": "string"}, **_edge_fields},
            "required": ["from", "to"],
        },
    },
    {
        "name": "disconnect",
        "description": "Remove the connection between two blocks.",
        "input_schema": {
            "type": "object",
            "properties": {"from": {"type": "string"}, "to": {"type": "string"}},
            "required": ["from", "to"],
        },
    },
    {
        "name": "add_task",
        "description": "Add a task to the project's task list.",
        "input_schema": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "area": {"type": "string", "enum": AREAS},
                "block": {"type": "string", "description": "Name of the block it belongs to, or empty."},
            },
            "required": ["title", "area"],
        },
    },
]

BLOCK_COLS = ["id", "kind", "parent_id", "instances", "width", "height", "name", "description", "operations", "tech", "x", "y"]
EDGE_COLS = ["id", "source_id", "target_id", "label", "description", "protocol", "kind"]


def snapshot(db: Session, project_id: str) -> dict:
    """The whole diagram as plain data, enough to put it back exactly."""
    blocks = db.scalars(select(models.Block).where(models.Block.project_id == project_id))
    edges = db.scalars(select(models.Edge).where(models.Edge.project_id == project_id))
    tasks = db.scalars(select(models.Task).where(models.Task.project_id == project_id))
    return {
        "blocks": [{c: getattr(b, c) for c in BLOCK_COLS} for b in blocks],
        "edges": [{c: getattr(e, c) for c in EDGE_COLS} for e in edges],
        "task_blocks": {t.id: t.block_id for t in tasks},
    }


def restore(db: Session, project_id: str, snap: dict, created_tasks: list[str]) -> None:
    """Put the diagram back as it was in `snap`, and remove tasks Claude added."""
    for t in db.scalars(select(models.Task).where(models.Task.id.in_(created_tasks or [""]))):
        db.delete(t)
    for e in db.scalars(select(models.Edge).where(models.Edge.project_id == project_id)):
        db.delete(e)
    db.flush()
    blocks = list(db.scalars(select(models.Block).where(models.Block.project_id == project_id)))
    for b in blocks:
        b.parent_id = None
    db.flush()
    for b in blocks:
        db.delete(b)
    db.flush()
    for raw in snap["blocks"]:
        db.add(models.Block(project_id=project_id, **{**raw, "parent_id": None}))
    db.flush()
    for raw in snap["blocks"]:
        if raw["parent_id"]:
            db.get(models.Block, raw["id"]).parent_id = raw["parent_id"]
    for raw in snap["edges"]:
        db.add(models.Edge(project_id=project_id, **raw))
    ids = {raw["id"] for raw in snap["blocks"]}
    for task_id, block_id in snap["task_blocks"].items():
        t = db.get(models.Task, task_id)
        if t and block_id in ids:
            t.block_id = block_id
    db.flush()


class Editor:
    """Runs Claude's tool calls on one project and records what changed."""

    tools = TOOLS

    def __init__(self, db: Session, project_id: str):
        self.db = db
        self.pid = project_id
        self.before = snapshot(db, project_id)
        self.changes: list[str] = []
        self.created_tasks: list[str] = []

    # ---- helpers ----
    def _blocks(self) -> list[models.Block]:
        return list(self.db.scalars(select(models.Block).where(models.Block.project_id == self.pid)))

    def _find(self, name) -> models.Block:
        key = str(name or "").strip().lower()
        blocks = self._blocks()
        for b in blocks:
            if b.name.strip().lower() == key:
                return b
        names = ", ".join(b.name for b in blocks) or "(none)"
        raise ValueError(f"no block named '{name}'. Existing blocks: {names}")

    def _edge(self, src: models.Block, dst: models.Block) -> models.Edge | None:
        q = select(models.Edge).where(models.Edge.project_id == self.pid)
        for e in self.db.scalars(q):
            if {e.source_id, e.target_id} == {src.id, dst.id}:
                return e
        return None

    def _abs(self, b: models.Block) -> tuple[float, float]:
        """Position on the whole canvas (children are stored relative to their box)."""
        x, y, seen = b.x, b.y, 0
        p = self.db.get(models.Block, b.parent_id) if b.parent_id else None
        while p and seen < 20:
            x, y, seen = x + p.x, y + p.y, seen + 1
            p = self.db.get(models.Block, p.parent_id) if p.parent_id else None
        return x, y

    def _box(self, name) -> models.Block | None:
        if name is None or str(name).strip() == "":
            return None
        g = self._find(name)
        if g.kind not in models.GROUP_KINDS:
            raise ValueError(f"'{g.name}' is not a box; only group blocks can hold other blocks")
        return g

    def _slot_in(self, g: models.Block, skip: str | None = None) -> tuple[float, float]:
        """Next free spot inside a box, growing the box if needed."""
        n = sum(1 for b in self._blocks() if b.parent_id == g.id and b.id != skip)
        x, y = 20 + (n % 2) * (BLOCK_W + 20), 44 + (n // 2) * (BLOCK_H + 30)
        g.width = max(g.width or GROUP_W, x + BLOCK_W + 20)
        g.height = max(g.height or GROUP_H, y + BLOCK_H + 20)
        return x, y

    def _slot_free(self, kind: str) -> tuple[float, float]:
        """A spot to the right of everything else, on the row for this kind of component."""
        from .ai import TIER
        top = [b for b in self._blocks() if not b.parent_id]
        right = max((b.x + (b.width or BLOCK_W) for b in top), default=-60)
        return right + 60, TIER.get(kind, 2) * ROW_H

    def _check_box(self, b: models.Block | None, inside) -> models.Block | None:
        """Raise before anything changes if `inside` is not a valid box for b."""
        g = self._box(inside)
        p = g
        while b is not None and p:
            if p.id == b.id:
                raise ValueError("a box cannot go inside itself")
            p = self.db.get(models.Block, p.parent_id) if p.parent_id else None
        return g

    def _set_box(self, b: models.Block, inside) -> str:
        g = self._check_box(b, inside)
        if g:
            b.x, b.y = self._slot_in(g, skip=b.id)
            b.parent_id = g.id
            return f" (inside {g.name})"
        b.x, b.y = self._abs(b)
        b.parent_id = None
        return ""

    @staticmethod
    def _apply_block_fields(b: models.Block, a: dict) -> None:
        if "description" in a:
            b.description = str(a["description"])
        if "tech" in a:
            b.tech = str(a["tech"]).strip()[:120] or None
        if "operations" in a:
            b.operations = [str(o) for o in a["operations"] or []]
        if "instances" in a:
            b.instances = max(1, min(1000, int(a["instances"] or 1)))

    @staticmethod
    def _apply_edge_fields(e: models.Edge, a: dict) -> None:
        if "label" in a:
            e.label = str(a["label"])[:120]
        if "protocol" in a:
            e.protocol = str(a["protocol"]).strip()[:40] or None
        if "kind" in a:
            e.kind = a["kind"] if a["kind"] in EDGE_KINDS else "request"
        if "description" in a:
            e.description = str(a["description"])

    # ---- tools ----
    def run(self, tool: str, args: dict) -> str:
        """Run one tool call; the text goes back to Claude as the tool result."""
        try:
            fn = getattr(self, f"t_{tool}", None)
            if fn is None:
                return f"Error: unknown tool {tool}"
            done = fn(args or {})
            self.db.flush()
            self.changes.append(done)
            return f"OK: {done}"
        except (ValueError, TypeError) as e:
            return f"Error: {e}"

    def t_add_block(self, a: dict) -> str:
        name = str(a.get("name", "")).strip()[:120]
        kind = a.get("kind")
        if not name or kind not in BLOCK_KINDS:
            raise ValueError("add_block needs a name and a valid kind")
        if any(b.name.strip().lower() == name.lower() for b in self._blocks()):
            raise ValueError(f"a block named '{name}' already exists; use update_block or another name")
        self._check_box(None, a.get("inside"))
        b = models.Block(project_id=self.pid, kind=kind, name=name, description="", operations=[], instances=1)
        if kind in models.GROUP_KINDS:
            b.width, b.height = GROUP_W, GROUP_H
        self._apply_block_fields(b, a)
        b.x, b.y = self._slot_free(kind)
        self.db.add(b)
        self.db.flush()
        where = self._set_box(b, a.get("inside")) if a.get("inside") else ""
        return f"Added {name} ({kind}){where}"

    def t_update_block(self, a: dict) -> str:
        b = self._find(a.get("name"))
        old = b.name
        what = []
        # Check everything first, so a bad call changes nothing.
        if "inside" in a:
            self._check_box(b, a["inside"])
        if a.get("kind") and a["kind"] != b.kind:
            if a["kind"] not in BLOCK_KINDS:
                raise ValueError(f"unknown kind {a['kind']}")
            if (a["kind"] in models.GROUP_KINDS) != (b.kind in models.GROUP_KINDS):
                raise ValueError("cannot turn a block into a box or a box into a block; delete and add instead")
        new = str(a.get("new_name") or "").strip()[:120]
        if new and new.lower() != b.name.strip().lower() and any(x.id != b.id and x.name.strip().lower() == new.lower() for x in self._blocks()):
            raise ValueError(f"a block named '{new}' already exists")
        if new and new != b.name:
            b.name = new
            what.append(f"renamed to {new}")
        if a.get("kind") and a["kind"] != b.kind:
            b.kind = a["kind"]
            what.append(f"kind {b.kind}")
        self._apply_block_fields(b, a)
        what += [f for f in ("description", "tech", "operations", "instances") if f in a]
        if "inside" in a:
            where = self._set_box(b, a["inside"])
            what.append(f"moved{where or ' out of its box'}")
        return f"Updated {old}: {', '.join(what) or 'no change'}"

    def t_delete_block(self, a: dict) -> str:
        b = self._find(a.get("name"))
        # Children stay on the canvas: move them to the deleted box's own parent.
        for c in self._blocks():
            if c.parent_id == b.id:
                cx, cy = self._abs(c)
                if b.parent_id:
                    px, py = self._abs(self.db.get(models.Block, b.parent_id))
                    c.x, c.y = cx - px, cy - py
                else:
                    c.x, c.y = cx, cy
                c.parent_id = b.parent_id
        for e in self.db.scalars(select(models.Edge).where(models.Edge.project_id == self.pid)):
            if b.id in (e.source_id, e.target_id):
                self.db.delete(e)
        self.db.flush()
        self.db.delete(b)
        return f"Deleted {b.name}"

    def t_connect(self, a: dict) -> str:
        src, dst = self._find(a.get("from")), self._find(a.get("to"))
        if src.id == dst.id:
            raise ValueError("cannot connect a block to itself")
        if self._edge(src, dst):
            raise ValueError(f"{src.name} and {dst.name} are already connected; use update_connection")
        e = models.Edge(project_id=self.pid, source_id=src.id, target_id=dst.id, label="", description="", kind="request")
        self._apply_edge_fields(e, a)
        self.db.add(e)
        return f"Connected {src.name} -> {dst.name}" + (f" ({e.label})" if e.label else "")

    def t_update_connection(self, a: dict) -> str:
        src, dst = self._find(a.get("from")), self._find(a.get("to"))
        e = self._edge(src, dst)
        if not e:
            raise ValueError(f"{src.name} and {dst.name} are not connected; use connect")
        self._apply_edge_fields(e, a)
        return f"Updated connection {src.name} -> {dst.name}"

    def t_disconnect(self, a: dict) -> str:
        src, dst = self._find(a.get("from")), self._find(a.get("to"))
        e = self._edge(src, dst)
        if not e:
            raise ValueError(f"{src.name} and {dst.name} are not connected")
        self.db.delete(e)
        return f"Removed connection {src.name} -> {dst.name}"

    def t_add_task(self, a: dict) -> str:
        title = str(a.get("title", "")).strip()[:200]
        if not title:
            raise ValueError("a task needs a title")
        area = a.get("area") if a.get("area") in AREAS else "backend"
        block = self._find(a["block"]) if str(a.get("block") or "").strip() else None
        t = models.Task(project_id=self.pid, title=title, area=models.TaskArea(area), block_id=block.id if block else None)
        self.db.add(t)
        self.db.flush()
        self.created_tasks.append(t.id)
        return f"Added task: {title}"
