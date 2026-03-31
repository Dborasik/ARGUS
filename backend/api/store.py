"""
api/store.py
────────────
Thread-safe camera store with optional DB persistence.

Two-phase init:
  CameraStore()         — safe without DB (import time, unit tests).
  store.connect(engine) — called once by lifespan. Idempotent (no-op if
                          already connected; lets tests inject their own engine
                          before the lifespan fires).

Reads (all/get/count/progress) are always served from in-memory state.
Writes (add/clear/clear_source/set_progress) update in-memory + DB.
"""

from __future__ import annotations

import threading
from typing import Optional

from models.camera import Camera, ScrapeProgress
from db.models import CameraRow, ScrapeProgressRow

_PROGRESS_ROW_ID = 1


class CameraStore:
    def __init__(self) -> None:
        self._cameras: dict[str, Camera] = {}
        self._lock = threading.Lock()
        self.progress: Optional[ScrapeProgress] = None
        self.scrape_running: bool = False
        self._engine = None
        self._Session = None

    # ── DB wiring ──────────────────────────────────────────────────────────────

    def connect(self, engine) -> None:
        """Wire to DB engine and load persisted state. Idempotent."""
        with self._lock:
            if self._engine is not None:
                return
            from db.session import make_session_factory
            self._engine = engine
            self._Session = make_session_factory(engine)
        self._load_from_db()

    def _load_from_db(self) -> None:
        """Repopulate in-memory state from DB. Resets ghost 'running' → 'done'."""
        with self._Session() as session:
            rows = session.query(CameraRow).all()
            cameras = {r.id: _row_to_camera(r) for r in rows}
            prog_row = session.get(ScrapeProgressRow, _PROGRESS_ROW_ID)
            if prog_row is not None:
                if prog_row.status == "running":
                    prog_row.status = "done"
                    session.commit()
                progress = _row_to_progress(prog_row)
            else:
                progress = None
        with self._lock:
            self._cameras = cameras
            self.progress = progress
            self.scrape_running = False

    # ── Writes ─────────────────────────────────────────────────────────────────

    def add(self, camera: Camera) -> None:
        with self._lock:
            self._cameras[camera.id] = camera
        if self._Session is not None:
            with self._Session() as session:
                session.merge(_camera_to_row(camera))
                session.commit()

    def clear(self) -> None:
        """Delete all cameras and the progress row."""
        with self._lock:
            self._cameras.clear()
        if self._Session is not None:
            with self._Session() as session:
                session.query(CameraRow).delete()
                session.query(ScrapeProgressRow).delete()
                session.commit()

    def clear_source(self, source_id: str) -> None:
        """Delete only cameras belonging to one source (id LIKE 'source_id:%')."""
        prefix = f"{source_id}:"
        with self._lock:
            self._cameras = {k: v for k, v in self._cameras.items()
                             if not k.startswith(prefix)}
        if self._Session is not None:
            with self._Session() as session:
                session.query(CameraRow).filter(
                    CameraRow.id.like(f"{source_id}:%")
                ).delete(synchronize_session=False)
                session.commit()

    def set_progress(self, progress: ScrapeProgress) -> None:
        with self._lock:
            self.progress = progress
            self.scrape_running = progress.status == "running"
        if self._Session is not None:
            with self._Session() as session:
                session.merge(_progress_to_row(progress))
                session.commit()

    # ── Reads ──────────────────────────────────────────────────────────────────

    def all(self) -> list[Camera]:
        with self._lock:
            return list(self._cameras.values())

    def get(self, cam_id: str) -> Camera | None:
        with self._lock:
            return self._cameras.get(cam_id)

    def count(self) -> int:
        with self._lock:
            return len(self._cameras)


# ── Conversion helpers ─────────────────────────────────────────────────────────

def _camera_to_row(c: Camera) -> CameraRow:
    return CameraRow(
        id=c.id, ip=c.ip, country=c.country, country_code=c.country_code,
        region=c.region, city=c.city, zip=c.zip, timezone=c.timezone,
        manufacturer=c.manufacturer, lat=c.lat, lng=c.lng, stream_url=c.stream_url,
        scene_description=c.scene_description,
        scene_analyzed_at=c.scene_analyzed_at,
        intel_brief=c.intel_brief,
        intel_brief_generated_at=c.intel_brief_generated_at,
    )


def _row_to_camera(r: CameraRow) -> Camera:
    return Camera(
        id=r.id, ip=r.ip, country=r.country, country_code=r.country_code,
        region=r.region, city=r.city, zip=r.zip, timezone=r.timezone,
        manufacturer=r.manufacturer, lat=r.lat, lng=r.lng, stream_url=r.stream_url,
        scene_description=r.scene_description,
        scene_analyzed_at=r.scene_analyzed_at,
        intel_brief=r.intel_brief,
        intel_brief_generated_at=r.intel_brief_generated_at,
    )


def _progress_to_row(p: ScrapeProgress) -> ScrapeProgressRow:
    return ScrapeProgressRow(
        row_id=_PROGRESS_ROW_ID,
        total_countries=p.total_countries,
        completed_countries=p.completed_countries,
        total_cameras=p.total_cameras,
        current_country_code=p.current_country_code,
        current_country_name=p.current_country_name,
        status=p.status,
        error=p.error,
        current_source_id=p.current_source_id,
        current_source_name=p.current_source_name,
        sources_total=p.sources_total,
        sources_completed=p.sources_completed,
        started_at=p.started_at,
        finished_at=p.finished_at,
    )


def _row_to_progress(r: ScrapeProgressRow) -> ScrapeProgress:
    return ScrapeProgress(
        total_countries=r.total_countries,
        completed_countries=r.completed_countries,
        total_cameras=r.total_cameras,
        current_country_code=r.current_country_code,
        current_country_name=r.current_country_name,
        status=r.status,
        error=r.error,
        current_source_id=r.current_source_id,
        current_source_name=r.current_source_name,
        sources_total=r.sources_total,
        sources_completed=r.sources_completed,
        started_at=r.started_at,
        finished_at=r.finished_at,
    )


# Module-level singleton
camera_store = CameraStore()
