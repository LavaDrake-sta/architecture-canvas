"""Core data model.

Project  - one system being designed (name + general description)
Block    - a component on the canvas (database, api, backend...) with its own name,
           description and list of operations it must perform
Edge     - a connection between two blocks, with its own description
Task     - a to-do item, optionally tied to a block, checked off when done
Member   - who can access a project and with which role
ChatMessage - the project's conversation with Claude
SpecDocument - the latest generated specification document, per language
Run      - one "Build with Claude" job: Claude Code works on a branch of the project's repo
"""
import enum
import uuid
from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, Enum, Float, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def new_id() -> str:
    return uuid.uuid4().hex


class BlockKind(str, enum.Enum):
    """Every component type on the palette. Stored as plain text, so adding one needs no migration."""
    # clients
    frontend = "frontend"
    mobile = "mobile"
    desktop = "desktop"
    user = "user"
    # network & edge
    gateway = "gateway"
    load_balancer = "load_balancer"
    cdn = "cdn"
    firewall = "firewall"
    # compute
    backend = "backend"
    api = "api"
    server = "server"
    container = "container"
    function = "function"
    worker = "worker"
    scheduler = "scheduler"
    # data
    database = "database"
    cache = "cache"
    storage = "storage"
    search = "search"
    warehouse = "warehouse"
    vector_db = "vector_db"
    # messaging
    queue = "queue"
    event_bus = "event_bus"
    notification = "notification"
    webhook = "webhook"
    # AI
    llm = "llm"
    agent = "agent"
    mcp = "mcp"
    # security
    auth = "auth"
    secrets = "secrets"
    # operations
    monitoring = "monitoring"
    logging = "logging"
    ci_cd = "ci_cd"
    # outside services
    external = "external"
    payment = "payment"
    # groups: boxes that contain other blocks
    group_docker = "group_docker"
    group_k8s = "group_k8s"
    group_network = "group_network"
    group_server = "group_server"
    group = "group"


GROUP_KINDS = {k.value for k in BlockKind if k.value.startswith("group")}


class EdgeKind(str, enum.Enum):
    """What a connection does."""
    request = "request"    # synchronous call / API request
    event = "event"        # asynchronous message or event
    data = "data"          # reads / writes data
    stream = "stream"      # realtime stream / websocket
    auth = "auth"          # authentication / authorization
    deploy = "deploy"      # runs on / deployed to
    depends = "depends"    # general dependency


class TaskArea(str, enum.Enum):
    design = "design"
    frontend = "frontend"
    backend = "backend"
    infra = "infra"
    security = "security"


class Role(str, enum.Enum):
    owner = "owner"
    editor = "editor"
    viewer = "viewer"


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    email: Mapped[str] = mapped_column(String(255), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    github_login: Mapped[str | None] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Project(Base):
    __tablename__ = "projects"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="")
    repo_url: Mapped[str | None] = mapped_column(String(500))
    local_path: Mapped[str | None] = mapped_column(String(500), nullable=True)  # the project's folder / git repo
    default_model: Mapped[str] = mapped_column(String(80), default="claude-sonnet-5-5")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    blocks: Mapped[list["Block"]] = relationship(back_populates="project", cascade="all, delete-orphan")
    edges: Mapped[list["Edge"]] = relationship(back_populates="project", cascade="all, delete-orphan")
    tasks: Mapped[list["Task"]] = relationship(back_populates="project", cascade="all, delete-orphan")
    members: Mapped[list["Member"]] = relationship(back_populates="project", cascade="all, delete-orphan")
    messages: Mapped[list["ChatMessage"]] = relationship(
        back_populates="project", cascade="all, delete-orphan", order_by="ChatMessage.created_at"
    )


class Block(Base):
    __tablename__ = "blocks"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(32))  # a BlockKind value
    parent_id: Mapped[str | None] = mapped_column(ForeignKey("blocks.id", ondelete="SET NULL"), nullable=True)
    instances: Mapped[int] = mapped_column(Integer, default=1, server_default="1")  # e.g. 3 servers
    width: Mapped[float | None] = mapped_column(Float, nullable=True)  # groups only
    height: Mapped[float | None] = mapped_column(Float, nullable=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="")
    operations: Mapped[list[str]] = mapped_column(JSON, default=list)
    tech: Mapped[str | None] = mapped_column(String(120))  # e.g. "PostgreSQL", "FastAPI"
    x: Mapped[float] = mapped_column(Float, default=0)
    y: Mapped[float] = mapped_column(Float, default=0)

    project: Mapped[Project] = relationship(back_populates="blocks")


class Edge(Base):
    __tablename__ = "edges"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    source_id: Mapped[str] = mapped_column(ForeignKey("blocks.id", ondelete="CASCADE"))
    target_id: Mapped[str] = mapped_column(ForeignKey("blocks.id", ondelete="CASCADE"))
    label: Mapped[str] = mapped_column(String(120), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    protocol: Mapped[str | None] = mapped_column(String(40))  # REST, gRPC, SQL, event...
    kind: Mapped[str] = mapped_column(String(16), default="request", server_default="request")  # an EdgeKind value

    project: Mapped[Project] = relationship(back_populates="edges")


class Task(Base):
    __tablename__ = "tasks"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    block_id: Mapped[str | None] = mapped_column(ForeignKey("blocks.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(String(200))
    area: Mapped[TaskArea] = mapped_column(Enum(TaskArea), default=TaskArea.backend)
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    branch: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    project: Mapped[Project] = relationship(back_populates="tasks")


class Member(Base):
    __tablename__ = "members"
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    role: Mapped[Role] = mapped_column(Enum(Role), default=Role.editor)

    project: Mapped[Project] = relationship(back_populates="members")


class ChatMessage(Base):
    __tablename__ = "chat_messages"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(16))  # "user" or "assistant"
    content: Mapped[str] = mapped_column(Text)
    # Diagram edits Claude made while answering (one line each), and what Undo needs to put them back.
    changes: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    undo: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    undone: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # Set in Python (microseconds) so a question and its reply never share a timestamp.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    project: Mapped[Project] = relationship(back_populates="messages")

    @property
    def undoable(self) -> bool:
        return self.undo is not None and not self.undone


class SpecDocument(Base):
    __tablename__ = "spec_documents"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    language: Mapped[str] = mapped_column(String(8))  # "he" or "en"
    content: Mapped[dict] = mapped_column(JSON)  # {title, summary, sections: [...]}
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class Run(Base):
    __tablename__ = "runs"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    task_id: Mapped[str | None] = mapped_column(ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="queued")  # queued, running, done, failed, cancelled
    title: Mapped[str] = mapped_column(String(200))
    prompt: Mapped[str] = mapped_column(Text)
    branch: Mapped[str | None] = mapped_column(String(200))
    base_branch: Mapped[str | None] = mapped_column(String(200))
    log: Mapped[str] = mapped_column(Text, default="")
    report: Mapped[str] = mapped_column(Text, default="")
    pr_url: Mapped[str | None] = mapped_column(String(500))
    files_changed: Mapped[int] = mapped_column(Integer, default=0)
    cost_usd: Mapped[float | None] = mapped_column(Float, nullable=True)
    sandbox: Mapped[bool | None] = mapped_column(Boolean, nullable=True)  # ran inside the Docker sandbox
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
