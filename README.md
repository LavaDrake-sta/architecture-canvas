# Architecture Canvas

[![CI](https://github.com/LavaDrake-sta/architecture-canvas/actions/workflows/ci.yml/badge.svg)](https://github.com/LavaDrake-sta/architecture-canvas/actions/workflows/ci.yml)

Design a software system as a diagram, talk it through with Claude, and let Claude Code build it.

You place blocks (API, database, queue, MCP server, LLM...) on a canvas, put them in boxes
(Docker host, Kubernetes, VPC), and describe what each block and each connection does.
Claude can draw the system for you, edit the diagram while you chat, write a specification
document, and then run Claude Code on a git branch to implement the parts you pick,
inside a Docker sandbox.

I built it to learn infrastructure hands-on: databases, Docker, git automation, WebSockets,
pseudo-terminals, and agent loops with tool use.

![The canvas: a sync platform for two APIs, drawn by Claude from a description](docs/screenshots/canvas.png)

| Chat edits the canvas (with undo) | A role prompt for every component |
|---|---|
| ![Chat](docs/screenshots/chat-edits.png) | ![Role prompt](docs/screenshots/role-prompt.png) |

| Build with Claude in a Docker sandbox |
|---|
| ![Build](docs/screenshots/build-sandbox.png) |

**Example:** [the print-ready architecture document](docs/examples/dual-api-sync-platform.pdf) for the system above
(A3: the diagram, a role prompt for each of the 18 components, and every connection). It was made end to end in the app:
a written system definition, AI Draw, a few chat edits, then Build with Claude implemented the rate-limit guard
(18 files, 20 passing tests) in the sandbox.

## What it does

- **Canvas** - 39 component types with logos, boxes that hold other blocks (nesting, resize),
  instances per block (x3 servers), typed connections (request, event, data, stream, auth...)
  with protocol and role, layers panel, properties panel.
- **AI Draw** - describe the system in words; Claude draws it, or completes your drawing.
- **Chat that edits the canvas** - Claude sees the diagram and can add, change, connect and
  remove blocks and tasks while it answers (a tool-use loop). Every change is listed under the
  reply with a one-click **Undo**.
- **Tasks** - a checklist per project; Claude can suggest an ordered plan from the diagram.
- **Export** - the diagram as PDF or SVG (with what every block does), and a full
  specification document written by Claude in Hebrew or English.
- **Git tab** - a repo per project: create, link or clone, private GitHub repo (GitHub CLI),
  pull/push, and `CLAUDE.md` + `docs/ARCHITECTURE.md` kept in sync with the diagram.
- **Build with Claude** - pick blocks or a task; the server opens a branch, runs Claude Code
  headless with the spec as its prompt, streams its log live, commits, pushes and opens a PR.
  Your main branch is never touched.
- **Docker sandbox** - Claude Code runs in a container that sees only the project folder:
  non-root, `--cap-drop ALL`, `no-new-privileges`, CPU/memory/process limits. It logs in with
  your Claude plan through a `claude setup-token` token passed by name only.
- **Terminal in the page** - a real shell in the project folder (xterm.js over a WebSocket,
  ConPTY on Windows / pty elsewhere), with an Origin check and API keys removed from its environment.
- **Errors you can see** - error boundaries instead of a white page, a debug panel with every
  failure, and server tracebacks printed next to the browser's errors.

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI["React + React Flow<br/>canvas, chat, Git tab,<br/>xterm.js terminal"]
    end
    subgraph Server["FastAPI (Python)"]
        API["REST API<br/>projects, blocks, edges, tasks"]
        AI["ai.py<br/>Anthropic API, tool use"]
        GIT["gitops.py<br/>git + GitHub CLI"]
        RUN["runner.py<br/>Build with Claude"]
        TERM["terminal.py<br/>WebSocket to pty"]
    end
    DB[("PostgreSQL 16<br/>Docker")]
    CLAUDE["Claude API"]
    subgraph Sandbox["Docker sandbox"]
        CC["Claude Code<br/>(headless)"]
    end
    REPO[("Project repo<br/>+ GitHub")]

    UI -- "HTTP /api" --> API
    UI -- "WebSocket" --> TERM
    API --> DB
    API --> AI --> CLAUDE
    API --> GIT --> REPO
    API --> RUN --> CC
    CC -- "edits files" --> REPO
    CC --> CLAUDE
```

**How a build runs:** `runner.py` checks the repo is clean, opens a `claude/<name>-<time>` branch,
writes the diagram into `CLAUDE.md`, and starts `claude -p --output-format stream-json` (in the
sandbox if chosen) with the spec on stdin. Each JSON event becomes a readable log line in the
page. At the end it commits, pushes, opens a PR and posts Claude's report to the project chat.

**How the chat edits the diagram:** `ai.chat()` sends the conversation with 7 tools
(`add_block`, `connect`, ...). When Claude calls one, `chat_tools.Editor` runs it against the
database and returns the result, until Claude answers in text. A snapshot taken before the
first change is what **Undo** restores. Everything commits together, so a failed answer
changes nothing.

A file-by-file guide (in Hebrew) is in [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md).

## Tech

| Part | Stack |
|---|---|
| Frontend | React 18, TypeScript, Vite, @xyflow/react, xterm.js, react-icons |
| Backend | FastAPI, SQLAlchemy 2, Pydantic v2, Anthropic SDK, pywinpty / pty |
| Data | PostgreSQL 16 (Docker), SQLite for tests |
| AI | Claude API (tool use, structured output), Claude Code CLI (headless, stream-json) |
| Infra | Docker, Docker Compose, nginx, GitHub Actions |

## Quick start

### Try it: the whole app in Docker

```bash
git clone https://github.com/LavaDrake-sta/architecture-canvas
cd architecture-canvas
cp .env.example .env          # add ANTHROPIC_API_KEY for the AI features
docker compose --profile app up --build
```

Open http://localhost:8080. The canvas, AI Draw, chat, export and the Git tab work here.
Build with Claude and the terminal are meant for local development, because they work on
folders on your own computer.

### Develop locally

Requirements: Docker Desktop, Python 3.12, Node 22, git. Optional: Claude Code and the GitHub CLI.

In VS Code, **Terminal > Run Task**:

1. `2. Backend: install` and `3. Frontend: install` (first time only)
2. Copy `.env.example` to `.env` and fill it in
3. `Run app (database + backend + frontend)`, then open http://127.0.0.1:5173

Or by hand:

```bash
docker compose up -d db                 # Postgres only

cd backend
python -m venv .venv
.venv\Scripts\activate                  # Windows (source .venv/bin/activate on Mac/Linux)
pip install -r requirements.txt
uvicorn app.main:app --reload           # http://127.0.0.1:8000/docs

cd ../frontend
npm install
npm run dev                             # http://127.0.0.1:5173
```

**Build with Claude in the sandbox:** run the task `Claude sandbox: build image`, then
`Claude Code: create sandbox token` (it runs `claude setup-token`; install Claude Code first with
`Claude Code: install` if needed) and put the token in `.env` as `CLAUDE_CODE_OAUTH_TOKEN`
(`CLAUDE_SANDBOX=docker` makes it the default). Check it with `Claude sandbox: check it works`.

**GitHub repos from the Git tab:** install the GitHub CLI (`winget install GitHub.cli`) and run
`gh auth login`.

### Setting up on a new machine

Things that came up when installing on a second Windows computer, all handled in the repo:

| Symptom | Cause and fix |
|---|---|
| `npm` fails with an execution-policy error | PowerShell blocks `npm.ps1`; the tasks call `npm.cmd` |
| Postgres: `port is already allocated` | Another Postgres uses 5432. Set `DB_PORT=5433` in `.env` and use `:5433` in `DATABASE_URL` |
| The page doesn't load at `localhost:5173` | Vite listens on `127.0.0.1` (on some machines `localhost` meant IPv6 only); open http://127.0.0.1:5173 |
| Vite crashes with `Unterminated string literal` in `node_modules` | A download was cut off; reinstall with `npm ci` |
| Git: `Author identity unknown` | No git user on the machine; commits use a fallback identity. Set your own with `git config --global user.name/user.email` |
| `claude` is not recognized after installing | The installer puts it in `%USERPROFILE%\.local\bin`; the tasks find it there |
| AI calls fail with `401` | `ANTHROPIC_API_KEY` must be the key itself (`sk-ant-...`), not its ID from the console |

## Tests

Six test suites cover the API, AI Draw, chat edits and undo, the Git tab and the whole
Build with Claude flow, including the sandbox command. Claude is replaced by fakes, so they need no API key:

```bash
cd backend
python -m tests.test_runs     # or the VS Code task "Backend: test" for all of them
```

CI runs them on every push, together with the frontend type check and build, the Docker
image builds, and a smoke test of the running stack.

## Security notes

- Everything listens on `127.0.0.1` only; it is a local tool, not a hosted service.
- Secrets live in `.env` (git-ignored). The terminal and the sandbox never get more than
  they need: keys are stripped from the shell, and the sandbox gets one login token by name.
- WebSockets skip CORS, so the terminal checks the `Origin` header itself.
- Claude Code on the host is limited to a short allow-list of commands; in the sandbox the
  container is the boundary. Not done yet: limiting the sandbox's network (egress allow-list).

## Roadmap

See [docs/roadmap.md](docs/roadmap.md). Next: network allow-list for the sandbox,
Alembic migrations, and collaboration (members and roles).
