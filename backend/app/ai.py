"""AI Draw: Claude turns the system description into blocks and connections.

Two modes:
- "replace":  draw the whole diagram from the project description (clears the canvas)
- "complete": keep what is on the canvas and add what Claude thinks is missing
"""
from typing import Literal

from fastapi import HTTPException

from .config import settings
from .models import BlockKind, Project
from .spec import project_to_spec

Mode = Literal["replace", "complete"]

from .models import GROUP_KINDS, EdgeKind

KINDS = [k.value for k in BlockKind if k.value not in GROUP_KINDS]
EDGE_KINDS = [k.value for k in EdgeKind]

DIAGRAM_TOOL = {
    "name": "submit_diagram",
    "description": "Submit the architecture diagram as component blocks and the connections between them.",
    "input_schema": {
        "type": "object",
        "properties": {
            "blocks": {
                "type": "array",
                "description": "Components to ADD to the canvas.",
                "items": {
                    "type": "object",
                    "properties": {
                        "key": {"type": "string", "description": "Short unique id for this new block, e.g. 'b1'."},
                        "kind": {"type": "string", "enum": KINDS},
                        "name": {"type": "string", "description": "Short kebab-case name, e.g. 'orders-db'."},
                        "tech": {"type": "string", "description": "Suggested technology, e.g. 'PostgreSQL'."},
                        "instances": {"type": "integer", "description": "How many copies run (e.g. 3 servers). Default 1."},
                        "description": {"type": "string", "description": "One or two sentences: what it is and why."},
                        "operations": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "3-6 concrete things this component must do.",
                        },
                    },
                    "required": ["key", "kind", "name", "description", "operations"],
                },
            },
            "edges": {
                "type": "array",
                "description": "Connections to ADD. 'from'/'to' are keys of new blocks or ids of existing blocks.",
                "items": {
                    "type": "object",
                    "properties": {
                        "from": {"type": "string"},
                        "to": {"type": "string"},
                        "label": {"type": "string", "description": "2-4 words, e.g. 'reads orders'."},
                        "protocol": {"type": "string", "description": "REST, SQL, gRPC, event, WebSocket..."},
                        "kind": {"type": "string", "enum": EDGE_KINDS, "description": "What the connection does."},
                        "description": {"type": "string"},
                    },
                    "required": ["from", "to", "label"],
                },
            },
            "notes": {
                "type": "string",
                "description": "Short notes for the user: assumptions made, what was added and why, open questions.",
            },
        },
        "required": ["blocks", "edges", "notes"],
    },
}

SYSTEM = """You are a senior software architect working inside a visual architecture editor.
The user designs systems as blocks (components) connected by edges. Block kinds: """ + ", ".join(KINDS) + """.
Design pragmatic, secure architectures sized to what the user described - no over-engineering.
Always include authentication where users log in, and keep databases behind backends/APIs (never connect a frontend straight to a database).
Answer only by calling the submit_diagram tool."""


def _model_for(project: Project) -> str:
    m = (project.default_model or "").strip()
    # Accept full model ids stored on the project; otherwise use the server default.
    return m if m.startswith("claude-") and any(c.isdigit() for c in m) else settings.ai_model


def _prompt(project: Project, mode: Mode, instructions: str) -> str:
    extra = f"\n\nExtra instructions from the user:\n{instructions.strip()}" if instructions.strip() else ""
    if mode == "replace":
        desc = project.description.strip() or "(no description given)"
        return (
            f"Design the architecture for this system.\n\nSystem name: {project.name}\n\nDescription:\n{desc}"
            f"{extra}\n\nReturn every block and connection the system needs."
        )
    existing = "\n".join(f"- id={b.id} kind={b.kind} name={b.name}" for b in project.blocks) or "(empty)"
    return (
        "Here is the user's current diagram:\n\n"
        f"{project_to_spec(project)}\n"
        f"Existing block ids (use these ids in edges to connect to existing blocks):\n{existing}"
        f"{extra}\n\n"
        "Add ONLY what is missing for this system to work well and securely: new blocks and new connections. "
        "Do not repeat existing blocks or connections. If nothing important is missing, return empty lists and say so in notes."
    )


def _client():
    """Create the Anthropic client, or explain what is missing."""
    if not settings.anthropic_api_key:
        raise HTTPException(400, "ANTHROPIC_API_KEY is missing. Add it to the .env file in the project root and restart the backend.")
    try:
        import anthropic
    except ImportError:
        raise HTTPException(500, "The 'anthropic' package is not installed. Run the '2. Backend: install' task again.")
    return anthropic, anthropic.Anthropic(api_key=settings.anthropic_api_key)


def _call_tool(project: Project, system: str, tool: dict, messages: list[dict], max_tokens: int = 8000) -> dict:
    """One Claude call that must answer through `tool`; returns the tool's input.

    Most models accept a forced tool_choice. Some newer models (with built-in thinking)
    refuse it with a 400, so we retry with tool_choice "auto" and a clear instruction
    to call the tool. If the model still answers in plain text, we ask once more.
    """
    anthropic, client = _client()
    name = tool["name"]
    must = f"\n\nAnswer ONLY by calling the `{name}` tool. Do not reply with plain text."

    def ask(choice: dict, msgs: list[dict], sys: str):
        return client.messages.create(
            model=_model_for(project), max_tokens=max_tokens, system=sys,
            tools=[tool], tool_choice=choice, messages=msgs,
        )

    def tool_input(msg):
        for part in msg.content:
            if part.type == "tool_use" and part.name == name:
                return part.input
        return None

    try:
        try:
            msg = ask({"type": "tool", "name": name}, messages, system)
        except anthropic.BadRequestError as e:
            if "tool_choice" not in str(e):
                raise
            msg = ask({"type": "auto"}, messages, system + must)
            if tool_input(msg) is None:
                retry = messages + [
                    {"role": "assistant", "content": [{"type": "text", "text": p.text} for p in msg.content if p.type == "text" and p.text] or "..."},
                    {"role": "user", "content": f"Please give the answer now by calling the `{name}` tool."},
                ]
                msg = ask({"type": "auto"}, retry, system + must)
    except anthropic.APIError as e:
        raise HTTPException(502, f"Claude API error: {e}")
    result = tool_input(msg)
    if result is None:
        raise HTTPException(502, "Claude did not return the expected answer. Try another model.")
    return result


def list_models() -> list[dict]:
    """Ask Anthropic which models this key can use. Empty list when there is no key or no answer."""
    if not settings.anthropic_api_key:
        return []
    try:
        anthropic, client = _client()
        return [{"id": m.id, "name": m.display_name or m.id} for m in client.models.list(limit=50)]
    except Exception:
        return []


def draw(project: Project, mode: Mode, instructions: str = "") -> dict:
    return _call_tool(project, SYSTEM, DIAGRAM_TOOL, [{"role": "user", "content": _prompt(project, mode, instructions)}])


# ---- chat ----
CHAT_SYSTEM = """You are Claude, the assistant inside Architecture Canvas, a visual editor where the user
designs a software system as blocks and connections and then builds it.
You see the current diagram and task list below. Help the user think about the design:
answer questions, point out what is missing, risky or insecure, and suggest concrete next steps.
Be concise and practical. Refer to blocks by their names. Reply in the user's language.

{context}"""


def _context(project: Project) -> str:
    tasks = "\n".join(f"- [{'x' if t.done else ' '}] ({t.area.value}) {t.title}" for t in project.tasks) or "(no tasks)"
    return f"{project_to_spec(project)}\n## Tasks\n{tasks}\n"


EDIT_RULES = """

## Editing the diagram
You can change the diagram yourself with the tools (add_block, update_block, delete_block,
connect, update_connection, disconnect, add_task). The canvas updates as soon as you answer.
- Use them when the user asks for a change, or agrees to one you suggested. If the user only asks
  a question, answer it and offer the change instead of making it.
- Refer to blocks by their exact names from the diagram above. Give new blocks short, unique names,
  and connect new blocks to the rest of the system.
- Never delete blocks unless the user clearly asked for it.
- If a tool returns an error, fix the call (for example use the exact name it lists) and try again.
- After changing things, say in a sentence or two what you changed. The user can undo it with one click."""


def chat(project: Project, history: list[tuple[str, str]], text: str, editor=None) -> str:
    """history: earlier (role, content) pairs, oldest first. Returns Claude's reply.

    With an `editor` (see chat_tools.Editor) Claude can call tools that change the diagram.
    We loop: send the conversation, run any tool calls Claude makes, send back the results,
    until Claude gives its final answer.
    """
    anthropic, client = _client()
    messages = [{"role": r, "content": c} for r, c in history[-20:]]
    messages.append({"role": "user", "content": text})
    system = CHAT_SYSTEM.format(context=_context(project)) + (EDIT_RULES if editor else "")
    extra = {"tools": editor.tools} if editor else {}
    said: list[str] = []
    try:
        for _ in range(12):  # at most 12 rounds of tool calls
            msg = client.messages.create(
                model=_model_for(project), max_tokens=4000, system=system, messages=messages, **extra,
            )
            said += [p.text.strip() for p in msg.content if p.type == "text" and p.text.strip()]
            calls = [p for p in msg.content if p.type == "tool_use"]
            if not editor or not calls:
                break
            messages.append({"role": "assistant", "content": msg.content})
            messages.append({"role": "user", "content": [
                {"type": "tool_result", "tool_use_id": c.id, "content": editor.run(c.name, c.input)} for c in calls
            ]})
    except anthropic.APIError as e:
        raise HTTPException(502, f"Claude API error: {e}")
    return "\n\n".join(said)


# ---- task suggestions ----
TASKS_TOOL = {
    "name": "submit_tasks",
    "description": "Submit implementation tasks for the system on the canvas.",
    "input_schema": {
        "type": "object",
        "properties": {
            "tasks": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "title": {"type": "string", "description": "Short imperative task, e.g. 'Create orders table'."},
                        "area": {"type": "string", "enum": ["design", "frontend", "backend", "infra", "security"]},
                        "block": {"type": "string", "description": "Name of the block this task belongs to, or empty."},
                    },
                    "required": ["title", "area"],
                },
            },
            "notes": {"type": "string", "description": "One or two sentences on the suggested order of work."},
        },
        "required": ["tasks", "notes"],
    },
}

TASKS_SYSTEM = """You are a tech lead turning an architecture diagram into an ordered implementation plan.
Write 5-15 small, concrete tasks in the order they should be done. Include security tasks where they matter.
Do not repeat tasks that already exist. Answer only by calling the submit_tasks tool."""


def suggest_tasks(project: Project) -> dict:
    return _call_tool(project, TASKS_SYSTEM, TASKS_TOOL, [{"role": "user", "content": _context(project)}])


# ---- specification document ----
SPEC_TOOL = {
    "name": "submit_spec",
    "description": "Submit the system specification document as ordered sections.",
    "input_schema": {
        "type": "object",
        "properties": {
            "title": {"type": "string", "description": "Document title, e.g. 'System Specification - <name>'."},
            "summary": {"type": "string", "description": "2-4 sentence executive summary."},
            "sections": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "heading": {"type": "string"},
                        "level": {"type": "integer", "enum": [1, 2], "description": "1 = chapter, 2 = sub-section."},
                        "paragraphs": {"type": "array", "items": {"type": "string"}},
                        "bullets": {"type": "array", "items": {"type": "string"}},
                        "table": {
                            "type": "object",
                            "properties": {
                                "columns": {"type": "array", "items": {"type": "string"}},
                                "rows": {"type": "array", "items": {"type": "array", "items": {"type": "string"}}},
                            },
                            "required": ["columns", "rows"],
                        },
                    },
                    "required": ["heading", "level"],
                },
            },
        },
        "required": ["title", "summary", "sections"],
    },
}

SPEC_SYSTEM = """You are a senior systems analyst writing a professional software specification document
(like an SRS / system design document) from an architecture diagram.
Write in {language}. Keep component names, technologies and protocol names exactly as given (in English).
Be concrete and specific to THIS system - no generic filler. Where something is not stated, make a
reasonable assumption and list it under Assumptions.

Use this chapter structure (level 1), with level 2 sub-sections where useful:
1. Introduction - purpose of the system, scope, intended users and roles
2. System overview - how the system works end to end, main flows
3. Architecture - one level-2 sub-section per component: role, responsibilities (bullets), technology
4. Interfaces and data flows - a table of the connections: from, to, protocol, what passes
5. Data - main entities and where they are stored
6. Functional requirements - numbered (FR-1, FR-2...) in a table: id, requirement, component
7. Non-functional requirements - security, performance, availability, privacy, maintainability
8. Assumptions, risks and open questions
Answer only by calling the submit_spec tool."""

LANGUAGES = {"he": "Hebrew", "en": "English"}


def write_spec(project: Project, language: str) -> dict:
    lang = LANGUAGES.get(language, "English")
    return _call_tool(
        project,
        SPEC_SYSTEM.format(language=lang),
        SPEC_TOOL,
        [{"role": "user", "content": _context(project)}],
        max_tokens=16000,
    )


# ---- layout: rows by architectural tier, left to right ----
TIER = {
    # 0: who uses the system / outside services
    "user": 0, "frontend": 0, "mobile": 0, "desktop": 0, "external": 0, "payment": 0,
    # 1: entry points and security
    "cdn": 1, "firewall": 1, "gateway": 1, "load_balancer": 1, "auth": 1, "api": 1, "webhook": 1,
    # 2: services and AI
    "backend": 2, "server": 2, "container": 2, "function": 2, "worker": 2, "scheduler": 2,
    "queue": 2, "event_bus": 2, "notification": 2, "llm": 2, "agent": 2, "mcp": 2,
    # 3: data
    "database": 3, "cache": 3, "storage": 3, "search": 3, "warehouse": 3, "vector_db": 3, "secrets": 3,
    # 4: operations
    "monitoring": 4, "logging": 4, "ci_cd": 4,
}
COL_W, ROW_H = 260, 190


def layout(kinds: list[str], top: float = 0, left: float = 0) -> list[tuple[float, float]]:
    """Return an (x, y) for each kind, grouped into rows by tier and centred per row."""
    rows: dict[int, list[int]] = {}
    for i, k in enumerate(kinds):
        rows.setdefault(TIER.get(k, 2), []).append(i)
    widest = max((len(v) for v in rows.values()), default=1)
    pos: list[tuple[float, float]] = [(0.0, 0.0)] * len(kinds)
    for r, (tier, idxs) in enumerate(sorted(rows.items())):
        offset = (widest - len(idxs)) * COL_W / 2
        for c, i in enumerate(idxs):
            pos[i] = (left + offset + c * COL_W, top + r * ROW_H)
    return pos
