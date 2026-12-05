from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import settings

# SQLite works with zero setup for local dev; Postgres (docker compose) is used when DATABASE_URL points to it.
_sqlite = settings.database_url.startswith("sqlite")
engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,
    # SQLite: allow use from FastAPI's worker threads. Postgres: fail fast if the database isn't running.
    connect_args={"check_same_thread": False} if _sqlite else {"connect_timeout": 5},
)
if _sqlite:
    # SQLite ignores foreign keys (and ON DELETE CASCADE) unless this is switched on per connection.
    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_conn, _record):
        dbapi_conn.execute("PRAGMA foreign_keys=ON")


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def add_missing_columns() -> list[str]:
    """Tiny migration step: add columns that exist in models.py but not yet in the database.

    create_all() only creates missing tables, never new columns of existing tables. This keeps
    old databases working when a model gains a column. (Use Alembic once the schema settles.)
    """
    added = []
    insp = inspect(engine)
    with engine.begin() as conn:
        for table in Base.metadata.sorted_tables:
            if not insp.has_table(table.name):
                continue
            existing = {c["name"] for c in insp.get_columns(table.name)}
            for col in table.columns:
                if col.name in existing:
                    continue
                ddl = f'ALTER TABLE {table.name} ADD COLUMN {col.name} {col.type.compile(engine.dialect)}'
                if col.server_default is not None:
                    ddl += f" DEFAULT '{col.server_default.arg}'"
                conn.execute(text(ddl))
                added.append(f"{table.name}.{col.name}")
    return added
