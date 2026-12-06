from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from .models import BlockKind, EdgeKind, TaskArea


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---- blocks ----
class BlockIn(BaseModel):
    model_config = ConfigDict(use_enum_values=True)
    kind: BlockKind
    name: str = Field(min_length=1, max_length=120)
    description: str = ""
    operations: list[str] = []
    tech: str | None = None
    x: float = 0
    y: float = 0
    parent_id: str | None = None
    instances: int = Field(default=1, ge=1, le=1000)
    width: float | None = None
    height: float | None = None


class BlockPatch(BaseModel):
    model_config = ConfigDict(use_enum_values=True)
    kind: BlockKind | None = None
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = None
    operations: list[str] | None = None
    tech: str | None = None
    x: float | None = None
    y: float | None = None
    parent_id: str | None = None
    instances: int | None = Field(default=None, ge=1, le=1000)
    width: float | None = None
    height: float | None = None


class BlockOut(ORM, BlockIn):
    id: str


# ---- edges ----
class EdgeIn(BaseModel):
    model_config = ConfigDict(use_enum_values=True)
    source_id: str
    target_id: str
    label: str = ""
    description: str = ""
    protocol: str | None = None
    kind: EdgeKind = EdgeKind.request


class EdgePatch(BaseModel):
    model_config = ConfigDict(use_enum_values=True)
    kind: EdgeKind | None = None
    label: str | None = None
    description: str | None = None
    protocol: str | None = None


class EdgeOut(ORM, EdgeIn):
    id: str


# ---- tasks ----
class TaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    area: TaskArea = TaskArea.backend
    block_id: str | None = None


class TaskPatch(BaseModel):
    title: str | None = None
    area: TaskArea | None = None
    done: bool | None = None
    branch: str | None = None


class TaskOut(ORM, TaskIn):
    id: str
    done: bool
    branch: str | None


# ---- projects ----
class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = ""
    repo_url: str | None = None


class ProjectPatch(BaseModel):
    name: str | None = None
    description: str | None = None
    repo_url: str | None = None
    default_model: str | None = None


class ProjectSummary(ORM):
    id: str
    name: str
    description: str


class ProjectOut(ProjectSummary):
    repo_url: str | None
    local_path: str | None = None
    default_model: str
    blocks: list[BlockOut]
    edges: list[EdgeOut]
    tasks: list[TaskOut]


# ---- AI ----
class AIDrawIn(BaseModel):
    mode: Literal["replace", "complete"] = "replace"
    instructions: str = ""


class AIDrawOut(BaseModel):
    project: ProjectOut
    notes: str
    added_blocks: int
    added_edges: int


class ChatIn(BaseModel):
    content: str = Field(min_length=1, max_length=8000)
    allow_edits: bool = True  # let Claude change the diagram while it answers


class ChatMessageOut(ORM):
    id: str
    role: str
    content: str
    changes: list[str] | None = None
    undoable: bool = False
    undone: bool | None = None


class AITasksOut(BaseModel):
    tasks: list[TaskOut]
    notes: str


class SpecDocIn(BaseModel):
    language: Literal["he", "en"] = "he"


class SpecDocOut(ORM):
    id: str
    language: str
    content: dict[str, Any]
    created_at: datetime


class ModelOption(BaseModel):
    id: str
    name: str


# ---- git ----
class GitInitIn(BaseModel):
    repo_name: str = Field(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9._-]+$")
    folder: str | None = None  # default: <workspace_dir>/<repo_name>
    create_github: bool = True
    private: bool = True


class GitHubCreateIn(BaseModel):
    repo_name: str = Field(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9._-]+$")
    private: bool = True


class GitLinkIn(BaseModel):
    folder: str | None = None  # an existing folder on this computer
    clone_url: str | None = None  # or clone this repo into <workspace_dir>


class GitSyncIn(BaseModel):
    diagram_svg: str | None = None  # saved as docs/architecture.svg
    push: bool = True


# ---- build with Claude ----
class RunIn(BaseModel):
    block_ids: list[str] = []  # empty = whole project
    task_id: str | None = None
    focus: Literal["all", "backend", "frontend", "design", "infra", "tests"] = "all"
    instructions: str = Field(default="", max_length=4000)
    open_pr: bool = True
    sandbox: bool | None = None  # run Claude Code in the Docker sandbox; None = the CLAUDE_SANDBOX setting


class RunOut(ORM):
    id: str
    status: str
    title: str
    branch: str | None
    base_branch: str | None
    log: str
    report: str
    pr_url: str | None
    files_changed: int
    cost_usd: float | None
    task_id: str | None
    sandbox: bool | None = None
    created_at: datetime
    finished_at: datetime | None


class RunSummary(ORM):
    id: str
    status: str
    title: str
    branch: str | None
    pr_url: str | None
    created_at: datetime
