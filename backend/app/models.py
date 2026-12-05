"""Core data model.

Project  - one system being designed (name + general description)
Block    - a component on the canvas (database, api, backend...) with its own name,
           description and list of operations it must perform
Edge     - a connection between two blocks, with its own description
Task     - a to-do item, optionally tied to a block, checked off when done
Member   - who can access a project and with which role
ChatMessage - the project's conversation with Claude
SpecDocument - the latest generated specification document, per language
"""
import enum
import uuid
from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, Enum, Float, ForeignKey, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def new_id() -> str:
    return uuid.uuid4().hex


class BlockKind(str, enum.Enum):
    frontend = "frontend"
    backend = "backend"
    api = "api"
    database = "database"
    cache = "cache"
    queue = "queue"
    auth = "auth"
    storage = "storage"
    worker = "worker"
    gateway = "gateway"
    external = "external"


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
    kind: Mapped[BlockKind] = mapped_column(Enum(BlockKind))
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
    # Set in Python (microseconds) so a question and its reply never share a timestamp.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    project: Mapped[Project] = relationship(back_populates="messages")


class SpecDocument(Base):
    __tablename__ = "spec_documents"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    language: Mapped[str] = mapped_column(String(8))  # "he" or "en"
    content: Mapped[dict] = mapped_column(JSON)  # {title, summary, sections: [...]}
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
