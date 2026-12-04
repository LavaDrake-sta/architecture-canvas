# Roadmap

Pace: near full-time (~25-30 h/week).

| Phase | Scope | Dates |
|---|---|---|
| 0. Foundation | Data model, repo, API CRUD, minimal canvas shell | Dec 4 - Dec 7 |
| 1. Canvas | Palette with logos, layers panel, rename, properties panel (description + operations), edge descriptions | Dec 8 - Dec 16 |
| 2. Spec + AI Draw | Diagram -> spec (`GET /projects/{id}/spec`), AI Draw from description, "complete my diagram" | Dec 17 - Dec 21 |
| 3. Execution | GitHub connect, Claude Agent SDK in Docker, branch per task, PR | Dec 22 - Jan 1 |
| 4. Tasks + chat | Tasks from blocks, check-off, Claude status chat, security review | Jan 2 - Jan 7 |
| 5. Settings + team | Model choice, invite/remove members, roles | Jan 8 - Jan 12 |

MVP (phases 0-3): ~Jan 1. Full version: ~Jan 12.

## Phase 0 status
- [x] Data model: Project, Block, Edge, Task, Member, User (`backend/app/models.py`)
- [x] REST API for projects/blocks/edges/tasks + spec export
- [x] Minimal React Flow shell
- [ ] Run locally end-to-end

## Phase 1 status (code written, not yet run)
- [x] Palette with a logo per component type (drag onto canvas or click)
- [x] Custom block nodes: logo, type colour, name, technology, operation count
- [x] Layers panel: blocks grouped by type, click to focus, double-click to rename, delete
- [x] Properties panel: block (name, type, tech, description, operations list), connection (label, protocol, description), project (name, system description, repo)
- [x] Connect blocks from any side; Delete/Backspace removes selection
- [x] Positions saved on drag; project switcher + new project
- [x] "Prompt" button shows the spec Claude will receive (copyable)
- [ ] Shared cloud Postgres for desktop + laptop
- [ ] Undo/redo, multi-select actions
- [ ] GitHub repo + first commit
- [ ] Auth (decided: GitHub OAuth in phase 3; single local user until then)
