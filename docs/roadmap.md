# Roadmap

Pace: near full-time (~25-30 h/week).

| Phase | Scope | Dates |
|---|---|---|
| 0. Foundation | Data model, repo, API CRUD, minimal canvas shell | Dec 4 - Dec 7 |
| 1. Canvas | Palette with logos, layers panel, rename, properties panel (description + operations), edge descriptions | Dec 8 - Dec 16 |
| 2. Spec + AI Draw | Diagram -> spec (`GET /projects/{id}/spec`), AI Draw from description, "complete my diagram" | Dec 17 - Dec 21 |
| 3. Execution | GitHub connect, Claude Code on a branch per run, PR | Dec 22 - Jan 1 (done Dec 6) |
| 4. Tasks + chat | Tasks from blocks, check-off, Claude status chat, security review | Jan 2 - Jan 7 |
| 5. Settings + team | Model choice, invite/remove members, roles | Jan 8 - Jan 12 |

MVP (phases 0-3): ~Jan 1. Full version: ~Jan 12.

## Phase 0 status
- [x] Data model: Project, Block, Edge, Task, Member, User (`backend/app/models.py`)
- [x] REST API for projects/blocks/edges/tasks + spec export
- [x] Minimal React Flow shell
- [x] Run locally end-to-end (SQLite by default, Postgres optional)

## Phase 1 status
- [x] Palette with a logo per component type (drag onto canvas or click)
- [x] Custom block nodes: logo, type colour, name, technology, operation count
- [x] Layers panel: blocks grouped by type, click to focus, double-click to rename, delete
- [x] Properties panel: block (name, type, tech, description, operations list), connection (label, protocol, description), project (name, system description, repo)
- [x] Connect blocks from any side; Delete/Backspace removes selection
- [x] Positions saved on drag; project switcher + new project
- [x] "Prompt" button shows the spec Claude will receive (copyable)
- [ ] Shared cloud Postgres for desktop + laptop
- [ ] Undo/redo, multi-select actions
- [x] GitHub repo (private) + first commit
- [ ] Auth (decided: GitHub OAuth in phase 3; single local user until then)

## Phase 2 status
- [x] Diagram -> prompt (`GET /projects/{id}/spec`, "Prompt" button)
- [x] AI Draw "Claude draws it": whole diagram from the system description (replaces canvas)
- [x] AI Draw "Complete my drawing": keeps the user's blocks, adds what is missing
- [x] Auto layout by tier (UI -> gateway/API/auth -> services -> data)
- [ ] Needs ANTHROPIC_API_KEY in `.env` to run (model: AI_MODEL, default claude-sonnet-5-5)
- [ ] Per-project model choice in the UI (phase 5)

## Phase 4 status (started early)
- [x] Tasks tab: add (area + linked block), check off, filter open/all, progress bar, jump to block
- [x] "Suggest tasks with AI": Claude turns the diagram into an ordered task list
- [x] Chat tab: talk to Claude about the project; it sees the diagram and tasks; history is saved
- [ ] Claude reports progress on its own work (needs phase 3)

## Export
- [x] Diagram as PDF: system name, description, every block with what it does (print > Save as PDF)
- [x] Diagram as SVG image
- [x] Specification document written by Claude in Hebrew or English; preview, PDF, Markdown; saved per language

## Canvas v2
- [x] 39 component types in 10 categories (clients, network, compute, data, messaging, AI incl. MCP/LLM/agent, security, ops, outside services) with search
- [x] Boxes that hold blocks: Docker host, Kubernetes cluster, network/VPC, server, generic group; drag in/out, resize, nest
- [x] Instances per block (x3 servers)
- [x] Connection types (request, event, data, stream, auth, deploy, depends) with their own line style; a new connection opens its properties
- [x] Technology brand logos; redesigned blocks
- [x] Model picker per project (list comes from your API key)
- [x] Startup step that adds new columns to an existing database

## Database
- [x] Postgres 16 in Docker is the default database (data volume, auto-restart, health check)
- [x] `app/tools/copy_db.py` copies all data between databases; SQLite data moved to Postgres
- [x] `/health` shows the database in use
- [ ] Shared cloud Postgres for desktop + laptop (same copy_db command, different target)
- [ ] Alembic migrations once the schema settles

## Git & Claude folder
- [x] Git tab: create a project repo (folder + README + CLAUDE.md + docs), link a folder, or clone
- [x] Private GitHub repo via GitHub CLI, or GITHUB_TOKEN; manual "link remote" fallback
- [x] Sync diagram -> CLAUDE.md / docs/ARCHITECTURE.md / docs/architecture.svg, commit and push
- [x] Branch, ahead/behind, changes, recent commits, pull/push, open folder / VS Code
- [x] Activity log of every git command (terminal style)
- [x] Claude Project kit: context file for a claude.ai Project
- [x] Real interactive terminal in the page (xterm.js + WebSocket + ConPTY/pty, Origin check, secrets stripped)
- [x] Chat edits the canvas: tool-use loop (add/update/delete/connect/tasks), one-click undo
- [x] Docker sandbox for Build with Claude: project folder only, non-root, no capabilities, CPU/memory/pids limits, setup-token login
- [ ] Sandbox network allow-list (egress proxy)

## Phase 3: Build with Claude (done)
- [x] Build dialog: selected blocks, a task, or the whole system; focus; extra instructions
- [x] Claude Code runs headless on a new branch (claude/<name>-<time>), with only allowed tools
- [x] Live log from stream-json events; cancel; one run per project
- [x] Commit, push, pull request (gh) or compare link; back to the original branch
- [x] Report posted to the project chat; task gets the branch
- [x] Uses your Claude login by default (CLAUDE_AUTH=subscription), API key optional
- [x] End-to-end tested with a fake Claude Code, and once for real
- [ ] Run Claude Code inside a Docker container for full isolation

## Portfolio
- [x] Whole app in Docker with one command (`docker compose --profile app up --build`, nginx + WebSocket)
- [x] GitHub Actions CI: backend tests, frontend build, Docker images, smoke test of the running stack
- [x] README: features, architecture diagram, quick start, security notes
- [x] Screenshots in the README, an example architecture PDF, and a demo video
- [ ] Make the repo public (history checked: no secrets committed)
- [ ] LinkedIn post
