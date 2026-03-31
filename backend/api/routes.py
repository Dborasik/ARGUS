"""
api/routes.py
─────────────
All HTTP endpoints.

Scrape & cameras:
  GET  /api/sources                  — list available source plugins
  POST /api/scrape/start             — kick off a background scrape (idempotent)
  GET  /api/scrape/progress          — SSE stream of ScrapeProgress events
  GET  /api/scrape/status            — snapshot of current scrape state
  GET  /api/cameras                  — return all scraped cameras as JSON
  GET  /api/cameras/{id}             — return a single camera record
  GET  /api/stream/proxy             — proxy a camera stream through the server

AI features (requires AI_ENABLED=true):
  GET  /api/ai/status                — check whether AI features are enabled
  POST /api/cameras/{id}/ai/intel    — SSE stream of an intelligence brief
  POST /api/ai/queue/add             — add camera IDs to the analysis queue
  POST /api/ai/queue/remove          — remove a camera from the queue
  POST /api/ai/queue/start           — start queue workers
  POST /api/ai/queue/stop            — stop queue workers (graceful)
  DELETE /api/ai/queue               — clear all pending queue items
  GET  /api/ai/queue/status          — snapshot of queue state
  GET  /api/ai/queue/progress        — SSE stream of queue progress events
"""

from __future__ import annotations

import asyncio
import json
import threading
from datetime import datetime, timezone
from typing import AsyncGenerator

import httpx
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from models.camera import Camera, ScrapeProgress, ScrapeSourceConfig
from models.ai import QueueProgressEvent, QueueStatus
from sources import SourceMeta, discover_sources, load_source
from api.store import camera_store
from config import settings

router = APIRouter()

# SSE subscribers: each active /scrape/progress client gets a queue
_sse_queues: list[asyncio.Queue] = []
_sse_lock = threading.Lock()


# ── SSE helpers ───────────────────────────────────────────────────────────────

def _broadcast_progress(progress: ScrapeProgress) -> None:
    """Push a progress event to every active SSE subscriber."""
    camera_store.set_progress(progress)
    payload = progress.model_dump_json()
    with _sse_lock:
        for q in _sse_queues:
            # Use put_nowait; if a client is lagging we drop the frame rather
            # than blocking the scraper thread.
            try:
                q.put_nowait(payload)
            except asyncio.QueueFull:
                pass


async def _sse_generator(queue: asyncio.Queue) -> AsyncGenerator[str, None]:
    """Yield SSE-formatted frames from the queue until the scrape ends."""
    try:
        while True:
            try:
                payload: str = await asyncio.wait_for(queue.get(), timeout=30)
            except asyncio.TimeoutError:
                # Heartbeat keeps the connection alive during slow sources/countries.
                yield ": heartbeat\n\n"
                continue
            yield f"data: {payload}\n\n"
            data = json.loads(payload)
            if data.get("status") in ("done", "error"):
                break
    finally:
        with _sse_lock:
            _sse_queues.remove(queue)


# ── Background scrape runner ──────────────────────────────────────────────────

def _run_scrape(source_configs: list[ScrapeSourceConfig]) -> None:
    """
    Target for the background thread.

    Runs each requested source sequentially. For sources with mode="clear",
    existing cameras for that source are deleted before scraping. For
    mode="merge", cameras are upserted — previously scraped cameras that no
    longer appear in the source are preserved in the store.

    Progress events from each source are enriched with multi-source context
    (current source name/index) before being broadcast. Inner 'done' events
    from non-final sources are remapped to 'running' so SSE clients don't
    close the stream prematurely.
    """
    sources_total = len(source_configs)
    started_at = datetime.now(timezone.utc).isoformat()

    try:
        for idx, cfg in enumerate(source_configs):
            mod = load_source(cfg.id)

            if cfg.mode == "clear":
                camera_store.clear_source(cfg.id)

            # Announce which source is starting before we call into it.
            _broadcast_progress(ScrapeProgress(
                total_countries=0,
                completed_countries=0,
                total_cameras=camera_store.count(),
                current_source_id=cfg.id,
                current_source_name=mod.SOURCE_NAME,
                sources_total=sources_total,
                sources_completed=idx,
                status="running",
                started_at=started_at,
            ))

            is_last = (idx == sources_total - 1)

            def _make_wrapper(sid: str, sname: str, sidx: int, last: bool, sa: str):
                def wrapper(p: ScrapeProgress) -> None:
                    fields = p.model_dump()
                    # Strip fields we re-inject explicitly below.
                    for k in ("current_source_id", "current_source_name",
                              "sources_total", "sources_completed",
                              "started_at", "finished_at"):
                        fields.pop(k, None)
                    # Prevent inner 'done' from terminating SSE clients early
                    # when more sources are still queued.
                    if fields.get("status") == "done" and not last:
                        fields["status"] = "running"
                    _broadcast_progress(ScrapeProgress(
                        **fields,
                        current_source_id=sid,
                        current_source_name=sname,
                        sources_total=sources_total,
                        sources_completed=sidx,
                        started_at=sa,
                    ))
                return wrapper

            def _make_camera_adder(sid: str):
                def add_namespaced(cam: Camera) -> None:
                    camera_store.add(cam.model_copy(update={"id": f"{sid}:{cam.id}"}))
                return add_namespaced

            mod.scrape(
                on_progress=_make_wrapper(cfg.id, mod.SOURCE_NAME, idx, is_last, started_at),
                on_camera=_make_camera_adder(cfg.id),
            )

        _broadcast_progress(ScrapeProgress(
            total_countries=0,
            completed_countries=0,
            total_cameras=camera_store.count(),
            sources_total=sources_total,
            sources_completed=sources_total,
            status="done",
            started_at=started_at,
            finished_at=datetime.now(timezone.utc).isoformat(),
        ))

    except Exception as exc:  # noqa: BLE001
        _broadcast_progress(ScrapeProgress(
            total_countries=0,
            completed_countries=0,
            total_cameras=camera_store.count(),
            status="error",
            error=str(exc),
            started_at=started_at,
            finished_at=datetime.now(timezone.utc).isoformat(),
        ))


# ── Endpoints ──────────────────────────────────────────────────────────────────

@router.get("/sources", response_model=list[SourceMeta])
def list_sources() -> list[SourceMeta]:
    """
    Return metadata for all discovered source plugins.
    Sources are listed regardless of whether their credentials are present;
    use the ``available`` field to determine if a source can be run.
    """
    return discover_sources()


class ScrapeStartBody(BaseModel):
    sources: list[ScrapeSourceConfig] | None = None
    """
    Sources to include in this scrape run, each with its scrape mode.
    When omitted (or null), all available+enabled-by-default sources are used
    with mode="clear".
    """


@router.post("/scrape/start", status_code=202)
def start_scrape(body: ScrapeStartBody | None = None) -> dict:
    """
    Kick off a scrape in the background.
    Returns 202 immediately.  Idempotent: a second call while a scrape is
    already running returns 409.

    Pass ``{"sources": [{"id": "insecam", "mode": "clear"}]}`` to control
    which sources run and whether each clears or merges existing data.
    Omit the body to use all available+enabled-by-default sources (mode=clear).
    """
    if camera_store.scrape_running:
        raise HTTPException(status_code=409, detail="Scrape already in progress")

    if body and body.sources:
        source_configs = body.sources
    else:
        source_configs = [
            ScrapeSourceConfig(id=s.id, mode="clear")
            for s in discover_sources() if s.available and s.enabled_default
        ]

    if not source_configs:
        raise HTTPException(status_code=400, detail="No sources selected or available")

    # Mark as running before the thread starts to close the TOCTOU window between
    # the scrape_running check above and the thread's first _broadcast_progress call.
    camera_store.set_progress(ScrapeProgress(
        total_countries=0,
        completed_countries=0,
        total_cameras=0,
        status="running",
        started_at=datetime.now(timezone.utc).isoformat(),
    ))
    thread = threading.Thread(target=_run_scrape, args=(source_configs,), daemon=True)
    thread.start()
    return {"status": "started"}


@router.get("/scrape/progress")
async def scrape_progress() -> StreamingResponse:
    """
    Server-Sent Events stream of ScrapeProgress JSON payloads.
    Connect before calling /scrape/start to avoid missing early events.
    """
    queue: asyncio.Queue = asyncio.Queue(maxsize=64)
    with _sse_lock:
        _sse_queues.append(queue)

    # If a scrape is already done, push the last known progress immediately
    # so the client doesn't hang waiting for an event that will never arrive.
    if camera_store.progress and camera_store.progress.status != "running":
        await queue.put(camera_store.progress.model_dump_json())

    return StreamingResponse(
        _sse_generator(queue),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/scrape/status")
def scrape_status() -> ScrapeProgress:
    """
    Return the current scrape state as a snapshot — no SSE connection required.
    Returns a zeroed ScrapeProgress with ``status="idle"`` if no scrape has run yet.
    """
    p = camera_store.progress
    if p is None:
        return ScrapeProgress(
            total_countries=0,
            completed_countries=0,
            total_cameras=0,
            status="idle",
        )
    return p


@router.get("/cameras", response_model=list[Camera])
def get_cameras() -> list[Camera]:
    """Return all currently-scraped cameras."""
    return camera_store.all()


@router.get("/cameras/{camera_id}", response_model=Camera)
def get_camera(camera_id: str) -> Camera:
    """Return a single camera by its ID."""
    cam = camera_store.get(camera_id)
    if cam is None:
        raise HTTPException(status_code=404, detail="Camera not found")
    return cam


@router.get("/stream/proxy")
async def proxy_stream(
    request: Request,
    url: str = Query(..., description="Stream URL to proxy"),
) -> StreamingResponse:
    """
    Pipe a camera's MJPEG stream through the server so the browser never
    connects directly to the camera (avoids mixed-content blocks on HTTPS).

    Only URLs that belong to a known camera in the store are accepted,
    preventing this endpoint from being used as an open HTTP relay.
    """
    known_urls = {c.stream_url for c in camera_store.all() if c.stream_url}
    if url not in known_urls:
        raise HTTPException(status_code=403, detail="URL not in camera index")

    timeout = httpx.Timeout(connect=8.0, read=None, write=None, pool=None)
    client = httpx.AsyncClient(timeout=timeout)
    try:
        request_ctx = client.stream("GET", url)
        response = await request_ctx.__aenter__()
    except httpx.RequestError as exc:
        await client.aclose()
        raise HTTPException(status_code=502, detail="Camera unreachable") from exc

    content_type = response.headers.get("content-type", "application/octet-stream")

    async def _pipe() -> AsyncGenerator[bytes, None]:
        try:
            async for chunk in response.aiter_bytes(chunk_size=4096):
                if await request.is_disconnected():
                    break
                yield chunk
        except httpx.RequestError:
            pass
        finally:
            await request_ctx.__aexit__(None, None, None)
            await client.aclose()

    return StreamingResponse(
        _pipe(),
        media_type=content_type,
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ── AI feature guard ───────────────────────────────────────────────────────────

def _require_ai() -> None:
    """Raise 503 when AI features are disabled."""
    if not settings.ai_enabled:
        raise HTTPException(status_code=503, detail="AI features are disabled")


# ── AI status ──────────────────────────────────────────────────────────────────

@router.get("/ai/status")
def ai_status() -> dict:
    """
    Return whether AI features are enabled and configured.
    Always succeeds — the frontend uses this to show or hide AI UI.
    """
    return {"enabled": settings.ai_enabled}


# ── Intelligence brief (SSE) ───────────────────────────────────────────────────

@router.post("/cameras/{camera_id}/ai/intel")
async def ai_intel_brief(camera_id: str) -> StreamingResponse:
    """
    Stream an OSINT intelligence brief for a camera.

    Yields SSE frames: {"chunk": "...", "done": false}
    Terminates with:  {"chunk": "",    "done": true}

    On completion, the brief and a generation timestamp are persisted to the
    camera record in the store (and DB if connected).
    """
    _require_ai()

    cam = camera_store.get(camera_id)
    if cam is None:
        raise HTTPException(status_code=404, detail="Camera not found")

    async def _generate() -> AsyncGenerator[str, None]:
        from ai.service import ai_service  # noqa: PLC0415

        chunks: list[str] = []
        try:
            async for chunk in ai_service.brief_camera(cam):
                chunks.append(chunk)
                yield f"data: {json.dumps({'chunk': chunk, 'done': False})}\n\n"
        except Exception as exc:  # noqa: BLE001
            yield f"data: {json.dumps({'chunk': '', 'done': True, 'error': str(exc)})}\n\n"
            return

        # Persist the complete brief to the camera record.
        full_text = "".join(chunks)
        now = datetime.now(timezone.utc).isoformat()
        updated = cam.model_copy(
            update={"intel_brief": full_text, "intel_brief_generated_at": now}
        )
        camera_store.add(updated)
        yield f"data: {json.dumps({'chunk': '', 'done': True})}\n\n"

    return StreamingResponse(
        _generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ── Analysis queue ─────────────────────────────────────────────────────────────

class _QueueAddBody(BaseModel):
    camera_ids: list[str]


class _QueueRemoveBody(BaseModel):
    camera_id: str


@router.post("/ai/queue/add")
def ai_queue_add(body: _QueueAddBody) -> dict:
    """
    Add one or more camera IDs to the analysis queue.
    Already-pending/processing cameras are skipped. Done/failed cameras are re-queued.
    Returns the count of IDs actually added.
    """
    _require_ai()
    from ai.queue import analysis_queue  # noqa: PLC0415

    queued = analysis_queue.add(body.camera_ids)
    return {"queued": queued}


@router.post("/ai/queue/remove")
def ai_queue_remove(body: _QueueRemoveBody) -> dict:
    """Remove a pending camera from the queue. No-op if processing/done/failed."""
    _require_ai()
    from ai.queue import analysis_queue  # noqa: PLC0415

    removed = analysis_queue.remove(body.camera_id)
    return {"removed": 1 if removed else 0}


@router.post("/ai/queue/start")
def ai_queue_start() -> dict:
    """Start queue workers. Idempotent."""
    _require_ai()
    from ai.queue import analysis_queue  # noqa: PLC0415

    analysis_queue.start_workers()
    return {"status": "running"}


@router.post("/ai/queue/stop")
def ai_queue_stop() -> dict:
    """Signal workers to stop after finishing their current job."""
    _require_ai()
    from ai.queue import analysis_queue  # noqa: PLC0415

    analysis_queue.stop_workers()
    return {"status": "stopped"}


@router.delete("/ai/queue")
def ai_queue_clear() -> dict:
    """Clear all pending items from the queue. Does not affect in-progress jobs."""
    _require_ai()
    from ai.queue import analysis_queue  # noqa: PLC0415

    cleared = analysis_queue.clear()
    return {"cleared": cleared}


@router.get("/ai/queue/status", response_model=QueueStatus)
def ai_queue_status() -> QueueStatus:
    """Return a snapshot of the current queue state."""
    _require_ai()
    from ai.queue import analysis_queue  # noqa: PLC0415

    return QueueStatus(**analysis_queue.get_status())


# Queue-level SSE subscribers (asyncio queues, one per connected client)
_queue_sse_lock = threading.Lock()


@router.get("/ai/queue/progress")
async def ai_queue_progress() -> StreamingResponse:
    """
    Server-Sent Events stream of QueueProgressEvent JSON payloads.

    Unlike the scrape progress stream, this stream never auto-closes — it
    runs until the client disconnects. Each event is a full QueueProgressEvent
    (status snapshot + optional log line and camera transition fields).
    """
    _require_ai()
    from ai.queue import analysis_queue  # noqa: PLC0415

    q, unsubscribe = analysis_queue.subscribe()

    # Push current status immediately so the client doesn't wait for the next event.
    await q.put(QueueProgressEvent(**analysis_queue.get_status()).model_dump_json())

    async def _stream() -> AsyncGenerator[str, None]:
        try:
            while True:
                try:
                    payload: str = await asyncio.wait_for(q.get(), timeout=30)
                except asyncio.TimeoutError:
                    yield ": heartbeat\n\n"
                    continue
                yield f"data: {payload}\n\n"
        finally:
            unsubscribe()

    return StreamingResponse(
        _stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
