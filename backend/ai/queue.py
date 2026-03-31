"""
ai/queue.py
───────────
Thread-safe scene-analysis queue.

All scene analysis — whether triggered from the detail panel (one camera) or
the bulk interface (many cameras) — passes through this singleton queue.
Workers dequeue camera IDs, fetch stream frames, call ai_service.analyze_scene(),
and persist the result back to the camera store.

Usage:
    from ai.queue import analysis_queue

    n = analysis_queue.add(["insecam:123", "insecam:456"])  # returns count queued
    analysis_queue.start_workers()                          # idempotent
    analysis_queue.stop_workers()                           # graceful shutdown
"""

from __future__ import annotations

import asyncio
import threading
from collections import deque
from datetime import datetime, timezone
from typing import Literal

from config import settings
from models.ai import QueueProgressEvent

# How long a worker sleeps (seconds) when the queue is empty before rechecking.
_POLL_INTERVAL = 1.0

CameraState = Literal["pending", "processing", "done", "failed"]


class _Entry:
    """Per-camera state tracked inside the queue."""

    __slots__ = ("camera_id", "state", "error")

    def __init__(self, camera_id: str) -> None:
        self.camera_id: str = camera_id
        self.state: CameraState = "pending"
        self.error: str | None = None


class AnalysisQueue:
    """
    Thread-safe queue that drives all scene-analysis jobs.

    Design invariants:
    - Re-adding a pending/processing camera is a no-op.
    - Re-adding a done/failed camera re-queues it (allows retries).
    - Workers finish their current job before honouring a stop signal.
    - Every state change emits a QueueProgressEvent to all SSE subscribers.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._pending: deque[str] = deque()    # ordered pending camera IDs
        self._entries: dict[str, _Entry] = {}  # camera_id → state
        self._workers: list[threading.Thread] = []
        self._stop_event = threading.Event()
        self._running = False
        # One asyncio.Queue per connected SSE client.
        self._sse_queues: list[asyncio.Queue] = []

    # ── Public API ──────────────────────────────────────────────────────────────

    def add(self, camera_ids: list[str]) -> int:
        """
        Add camera IDs to the pending queue.

        Skips IDs that are currently pending or processing.
        Re-queues done/failed IDs to allow re-analysis.
        Returns the number of IDs actually added.
        """
        added = 0
        with self._lock:
            for cid in camera_ids:
                existing = self._entries.get(cid)
                if existing is not None and existing.state in ("pending", "processing"):
                    continue
                self._entries[cid] = _Entry(cid)
                self._pending.append(cid)
                added += 1
        if added:
            self._broadcast()
        return added

    def remove(self, camera_id: str) -> bool:
        """
        Remove a camera from the pending queue.
        No-op if the camera is processing, done, or failed.
        Returns True if the camera was removed.
        """
        with self._lock:
            entry = self._entries.get(camera_id)
            if entry is None or entry.state != "pending":
                return False
            try:
                self._pending.remove(camera_id)
            except ValueError:
                return False
            del self._entries[camera_id]
        self._broadcast()
        return True

    def clear(self) -> int:
        """
        Remove all pending cameras from the queue.
        Does not interrupt cameras currently being processed.
        Returns the count removed.
        """
        removed: list[str] = []
        with self._lock:
            for cid, entry in list(self._entries.items()):
                if entry.state == "pending":
                    try:
                        self._pending.remove(cid)
                    except ValueError:
                        pass
                    del self._entries[cid]
                    removed.append(cid)
        if removed:
            self._broadcast(log=f"[CLEAR] {len(removed)} pending job(s) removed")
        return len(removed)

    def start_workers(self) -> None:
        """
        Start the worker pool. Idempotent — safe to call when already running.
        Worker count is read from settings.ai_queue_workers at start time.
        """
        with self._lock:
            if self._running:
                return
            self._running = True
            self._stop_event.clear()
            self._workers = [
                threading.Thread(target=self._worker_loop, daemon=True)
                for _ in range(settings.ai_queue_workers)
            ]
            for t in self._workers:
                t.start()
        self._broadcast(log="[QUEUE] Workers started")

    def stop_workers(self) -> None:
        """
        Signal workers to stop. Workers finish their current job before exiting.
        Safe to call when workers are not running.
        """
        with self._lock:
            if not self._running:
                return
            self._running = False
        self._stop_event.set()
        self._broadcast(log="[QUEUE] Stop signal sent — workers will finish current jobs")

    def get_status(self) -> dict:
        """Return a plain-dict snapshot of current queue state."""
        with self._lock:
            counts: dict[str, int] = {"pending": 0, "processing": 0, "done": 0, "failed": 0}
            for entry in self._entries.values():
                counts[entry.state] += 1
            running = self._running
        return {
            "pending": counts["pending"],
            "processing": counts["processing"],
            "done": counts["done"],
            "failed": counts["failed"],
            "running": running,
            "workers": settings.ai_queue_workers,
        }

    def subscribe(self) -> tuple[asyncio.Queue, object]:
        """
        Register an SSE subscriber.

        Returns (asyncio_queue, unsubscribe_callable).
        The queue receives QueueProgressEvent JSON strings.
        Call the unsubscribe callable when the client disconnects.
        """
        q: asyncio.Queue = asyncio.Queue(maxsize=128)
        with self._lock:
            self._sse_queues.append(q)

        def _unsubscribe() -> None:
            with self._lock:
                try:
                    self._sse_queues.remove(q)
                except ValueError:
                    pass

        return q, _unsubscribe

    # ── Internal helpers ────────────────────────────────────────────────────────

    def _broadcast(
        self,
        *,
        log: str | None = None,
        started_camera_id: str | None = None,
        completed_camera_id: str | None = None,
        completed_state: str | None = None,
    ) -> None:
        """Build a QueueProgressEvent and push it to all SSE subscribers."""
        status = self.get_status()
        event = QueueProgressEvent(
            **status,
            log=log,
            started_camera_id=started_camera_id,
            completed_camera_id=completed_camera_id,
            completed_state=completed_state,
        )
        payload = event.model_dump_json()
        with self._lock:
            queues = list(self._sse_queues)
        for q in queues:
            try:
                q.put_nowait(payload)
            except asyncio.QueueFull:
                pass

    def _dequeue_next(self) -> str | None:
        """Pop the next pending camera ID and mark it as processing. Thread-safe."""
        with self._lock:
            while self._pending:
                cid = self._pending.popleft()
                entry = self._entries.get(cid)
                if entry is not None and entry.state == "pending":
                    entry.state = "processing"
                    return cid
        return None

    def _mark(
        self,
        camera_id: str,
        state: CameraState,
        error: str | None = None,
    ) -> None:
        """Update the state of a camera entry. Thread-safe."""
        with self._lock:
            entry = self._entries.get(camera_id)
            if entry is not None:
                entry.state = state
                entry.error = error

    # ── Worker loop ─────────────────────────────────────────────────────────────

    def _worker_loop(self) -> None:
        """
        Background thread target: dequeue → analyse → persist.

        Imported lazily to avoid circular imports at module load time.
        Runs until stop_workers() is called and the current job finishes.
        """
        from ai.service import ai_service  # noqa: PLC0415 (lazy import by design)
        from api.store import camera_store  # noqa: PLC0415

        while not self._stop_event.is_set():
            camera_id = self._dequeue_next()

            if camera_id is None:
                self._stop_event.wait(timeout=_POLL_INTERVAL)
                continue

            self._broadcast(
                log=f"[START] {camera_id}",
                started_camera_id=camera_id,
            )

            camera = camera_store.get(camera_id)
            if camera is None:
                self._mark(camera_id, "failed", "camera not found in store")
                self._broadcast(
                    log=f"[FAIL] {camera_id} — camera not found in store",
                    completed_camera_id=camera_id,
                    completed_state="failed",
                )
                continue

            if not camera.stream_url:
                self._mark(camera_id, "failed", "no stream URL")
                self._broadcast(
                    log=f"[FAIL] {camera_id} — no stream URL",
                    completed_camera_id=camera_id,
                    completed_state="failed",
                )
                continue

            try:
                description = asyncio.run(
                    _collect_scene_description(ai_service, camera)
                )
                now = datetime.now(timezone.utc).isoformat()
                updated = camera.model_copy(
                    update={"scene_description": description, "scene_analyzed_at": now}
                )
                camera_store.add(updated)
                self._mark(camera_id, "done")
                self._broadcast(
                    log=f"[DONE] {camera_id}",
                    completed_camera_id=camera_id,
                    completed_state="done",
                )
            except Exception as exc:  # noqa: BLE001
                self._mark(camera_id, "failed", str(exc))
                self._broadcast(
                    log=f"[FAIL] {camera_id} — {exc}",
                    completed_camera_id=camera_id,
                    completed_state="failed",
                )


async def _collect_scene_description(ai_service: object, camera: object) -> str:
    """Collect all streamed chunks from analyze_scene into a single string."""
    parts: list[str] = []
    async for chunk in ai_service.analyze_scene(camera):  # type: ignore[attr-defined]
        parts.append(chunk)
    return "".join(parts)


# Module-level singleton — import this, not the class.
analysis_queue = AnalysisQueue()
