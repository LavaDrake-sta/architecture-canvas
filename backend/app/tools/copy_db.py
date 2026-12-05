"""Copy every project from one database to another (e.g. the local SQLite file to Postgres).

Run from the backend folder:
    .venv\\Scripts\\python -m app.tools.copy_db --target postgresql+psycopg://canvas:canvas@localhost:5432/canvas

Creates the tables in the target if needed and refuses to run if the target already has projects
(pass --force to add the rows anyway). Works for any target URL, so moving to a cloud Postgres
later is the same command with a different --target.
"""
import argparse
import sys

from sqlalchemy import create_engine, func, insert, inspect, select

from app.db import Base
from app import models  # noqa: F401  (registers all tables on Base.metadata)


def ordered_blocks(rows):
    """Groups before the blocks inside them, so the parent_id foreign key is always satisfied."""
    by_id = {r["id"]: r for r in rows}

    def depth(r, n=0):
        p = by_id.get(r["parent_id"]) if r.get("parent_id") else None
        return depth(p, n + 1) if p and n < 50 else n

    return sorted(rows, key=depth)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--source", default="sqlite:///./canvas.db")
    ap.add_argument("--target", required=True)
    ap.add_argument("--force", action="store_true", help="copy even if the target already has projects")
    args = ap.parse_args()

    print(f"Copying {args.source} -> {args.target.split('@')[-1]}", flush=True)
    src = create_engine(args.source)
    pg = args.target.startswith("postgresql")
    dst = create_engine(args.target, connect_args={"connect_timeout": 10} if pg else {})
    Base.metadata.create_all(dst)
    print("Tables ready in target.", flush=True)

    with dst.connect() as c:
        existing = c.execute(select(func.count()).select_from(models.Project.__table__)).scalar_one()
    if existing and not args.force:
        print(f"Target already has {existing} project(s). Nothing copied. Use --force to copy anyway.")
        return 1

    total = 0
    with src.connect() as s, dst.begin() as d:
        insp = inspect(s)
        src_tables = set(insp.get_table_names())
        for table in Base.metadata.sorted_tables:  # parents before children
            if table.name not in src_tables:
                continue
            src_cols = {c["name"] for c in insp.get_columns(table.name)}
            cols = [c for c in table.columns if c.name in src_cols]
            rows = [dict(r._mapping) for r in s.execute(select(*cols))]
            if table.name == "blocks":
                rows = ordered_blocks(rows)
                # Insert one by one so each group exists before its children.
                for r in rows:
                    d.execute(insert(table), [r])
            elif rows:
                d.execute(insert(table), rows)
            print(f"{table.name:16} {len(rows):5} rows", flush=True)
            total += len(rows)
    print(f"Done: {total} rows copied.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
