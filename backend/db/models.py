"""
db/models.py
────────────
SQLAlchemy ORM table definitions.

  cameras         — one row per Camera (PK = camera.id)
  scrape_progress — single-row state table (PK always = 1)
"""

from __future__ import annotations

from sqlalchemy import Column, Float, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass


class CameraRow(Base):
    __tablename__ = "cameras"

    id           = Column(String, primary_key=True)
    ip           = Column(String, nullable=True)
    country      = Column(String, nullable=True)
    country_code = Column(String, nullable=True)
    region       = Column(String, nullable=True)
    city         = Column(String, nullable=True)
    zip          = Column(String, nullable=True)   # String: leading zeros, intl formats
    timezone     = Column(String, nullable=True)
    manufacturer = Column(String, nullable=True)
    lat          = Column(Float,  nullable=False)
    lng          = Column(Float,  nullable=False)
    stream_url   = Column(Text,   nullable=True)   # Text: URLs can exceed 255 chars
    # AI-enriched fields — populated on demand, never by the scraper
    scene_description      = Column(Text,   nullable=True)
    scene_analyzed_at      = Column(String, nullable=True)  # ISO 8601 UTC
    intel_brief            = Column(Text,   nullable=True)
    intel_brief_generated_at = Column(String, nullable=True)  # ISO 8601 UTC


class ScrapeProgressRow(Base):
    __tablename__ = "scrape_progress"

    row_id               = Column(Integer, primary_key=True, default=1)
    total_countries      = Column(Integer, nullable=False, default=0)
    completed_countries  = Column(Integer, nullable=False, default=0)
    total_cameras        = Column(Integer, nullable=False, default=0)
    current_country_code = Column(String,  nullable=True)
    current_country_name = Column(String,  nullable=True)
    status               = Column(String,  nullable=False, default="idle")
    error                = Column(Text,    nullable=True)
    current_source_id    = Column(String,  nullable=True)
    current_source_name  = Column(String,  nullable=True)
    sources_total        = Column(Integer, nullable=False, default=0)
    sources_completed    = Column(Integer, nullable=False, default=0)
    started_at           = Column(Text,    nullable=True)
    finished_at          = Column(Text,    nullable=True)
