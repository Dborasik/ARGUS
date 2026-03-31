"""
models/camera.py
────────────────
Shared data models used by both the scraper and the API layer.
"""

from pydantic import BaseModel, Field


class ScrapeSourceConfig(BaseModel):
    """One source entry in a scrape request, with its scrape mode."""
    id: str
    mode: str = "clear"  # "clear" | "merge"


class Camera(BaseModel):
    """
    All data extracted for a single Insecam camera listing.

    Fields mirror the information available on each /en/view/<id>/ page.
    Optional fields are None when Insecam does not expose the value.
    """
    id: str = Field(..., description="Namespaced camera ID: '<source_id>:<raw_id>', e.g. 'insecam:847392'")
    ip: str | None = Field(None, description="Host IP address extracted from the stream URL")
    country: str | None = None
    country_code: str | None = None
    region: str | None = None
    city: str | None = None
    zip: str | None = None
    timezone: str | None = None
    manufacturer: str | None = None
    lat: float = Field(..., description="WGS-84 latitude, required for map placement")
    lng: float = Field(..., description="WGS-84 longitude, required for map placement")
    stream_url: str | None = Field(
        None,
        description=(
            "Absolute URL to the MJPEG/snapshot stream. "
            "Connecting to this URL exposes the client's IP to the camera host."
        ),
    )
    # ── AI-enriched fields (populated on demand, never by the scraper) ────────
    scene_description: str | None = Field(
        None,
        description="AI-generated scene description from a stream frame analysis.",
    )
    scene_analyzed_at: str | None = Field(
        None,
        description="ISO 8601 UTC timestamp of the last scene analysis.",
    )
    intel_brief: str | None = Field(
        None,
        description="AI-generated OSINT intelligence brief for this camera.",
    )
    intel_brief_generated_at: str | None = Field(
        None,
        description="ISO 8601 UTC timestamp of the last intelligence brief generation.",
    )


class ScrapeProgress(BaseModel):
    """Real-time progress emitted over the SSE stream."""
    total_countries: int
    completed_countries: int
    total_cameras: int
    current_country_code: str | None = None
    current_country_name: str | None = None
    status: str  # "running" | "done" | "error"
    error: str | None = None
    # ── Multi-source context (injected by the orchestrator) ───────────────────
    # Sources set these fields via their on_progress callback; the orchestrator
    # always overrides them with the correct outer context before broadcasting.
    current_source_id: str | None = None
    current_source_name: str | None = None
    sources_total: int = 0
    sources_completed: int = 0
    # ── Timestamps ────────────────────────────────────────────────────────────
    started_at: str | None = None   # ISO 8601 UTC, set when scrape begins
    finished_at: str | None = None  # ISO 8601 UTC, set on done/error
