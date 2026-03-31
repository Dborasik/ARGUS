"""
db/init_db.py
─────────────
Schema bootstrap. Safe to call repeatedly (IF NOT EXISTS semantics).
Future: replace with Alembic once schema stabilises.
"""

from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from db.models import Base

# Columns added after the initial schema. Applied via ALTER TABLE for
# existing databases; silently ignored for fresh databases (create_all
# already includes them).
_MIGRATIONS = [
    "ALTER TABLE cameras ADD COLUMN scene_description TEXT",
    "ALTER TABLE cameras ADD COLUMN scene_analyzed_at TEXT",
    "ALTER TABLE cameras ADD COLUMN intel_brief TEXT",
    "ALTER TABLE cameras ADD COLUMN intel_brief_generated_at TEXT",
]


def init_db(engine) -> None:
    Base.metadata.create_all(bind=engine)
    _apply_migrations(engine)


def _apply_migrations(engine) -> None:
    """
    Apply additive schema migrations for existing databases.

    Each statement is attempted individually; OperationalError is silently
    swallowed when a column already exists (which is the normal case for
    both fresh DBs — where create_all already added the column — and DBs
    that have run this migration before).
    """
    for stmt in _MIGRATIONS:
        try:
            with engine.connect() as conn:
                conn.execute(text(stmt))
                conn.commit()
        except OperationalError:
            pass  # Column already present
