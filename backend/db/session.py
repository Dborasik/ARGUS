"""
db/session.py
─────────────
Engine and session factory.

Auto-applies StaticPool for sqlite:///:memory: (required in tests so all
threads share one connection). Auto-applies check_same_thread=False for
any SQLite URL (pysqlite default rejects cross-thread use).
"""

from __future__ import annotations

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


def make_engine(database_url: str, **kwargs):
    if database_url == "sqlite:///:memory:":
        kwargs.setdefault("connect_args", {"check_same_thread": False})
        kwargs.setdefault("poolclass", StaticPool)
    elif database_url.startswith("sqlite"):
        kwargs.setdefault("connect_args", {"check_same_thread": False})
    return create_engine(database_url, **kwargs)


def make_session_factory(engine):
    return sessionmaker(bind=engine, autocommit=False, autoflush=False)
