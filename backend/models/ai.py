"""
models/ai.py
────────────
Pydantic models for the AI subsystem.
Mirrored in frontend/src/types/index.ts.
"""

from __future__ import annotations

from pydantic import BaseModel


class QueueStatus(BaseModel):
    """Snapshot of the analysis queue's current state."""

    pending: int
    processing: int
    done: int
    failed: int
    running: bool
    workers: int


class QueueProgressEvent(BaseModel):
    """
    SSE event payload emitted by GET /ai/queue/progress.

    Status fields mirror QueueStatus.

    log                 — human-readable log line for this event (if any).
    started_camera_id   — camera that just entered the processing state.
    completed_camera_id — camera that just transitioned to done or failed.
    completed_state     — "done" or "failed"; always set when completed_camera_id is set.
    """

    pending: int
    processing: int
    done: int
    failed: int
    running: bool
    workers: int
    log: str | None = None
    started_camera_id: str | None = None
    completed_camera_id: str | None = None
    completed_state: str | None = None  # "done" | "failed"
