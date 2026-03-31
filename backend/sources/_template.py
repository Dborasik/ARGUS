"""
sources/_template.py
────────────────────
Template and reference documentation for ARGUS source plugins.

This file is intentionally prefixed with '_' so the source loader skips it.
Copy it to sources/<your_source_name>.py (or sources/<name>/__init__.py for
sources that need private helper modules) and fill in the blanks.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
WHAT IS A SOURCE?
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

A source is a self-contained Python module (or package) that knows how to
fetch publicly accessible camera data from one particular origin — a website
crawl, a REST API, a static dataset, etc. — and emit it in ARGUS's standard
Camera format.

Sources are discovered automatically at runtime. To add a source, drop a
Python file (or package directory) into backend/sources/. To remove one,
delete it. No other code needs to change.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
REQUIRED MODULE-LEVEL ATTRIBUTES
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

All five attributes below must be present at import time. The loader will
skip (with a warning) any source module that is missing one.
"""

from __future__ import annotations

from collections.abc import Callable

from models.camera import Camera, ScrapeProgress

# ── Required source metadata ─────────────────────────────────────────────────

SOURCE_ID = "my_source"
"""
Unique identifier for this source. Use lowercase letters, digits, and
underscores only. Must be unique across all installed sources — the
orchestrator uses this as the key when the user selects sources to run.

Examples: "insecam", "shodan_api", "public_feed"
"""

SOURCE_NAME = "My Source"
"""Human-readable display name shown in the boot screen source list."""

SOURCE_DESCRIPTION = "One-line description of what this source fetches."
"""
Brief description shown under the source name in the UI.
Should explain what the data origin is and what kind of cameras it covers.
"""

SOURCE_ENABLED_DEFAULT = True
"""
Whether this source is pre-selected when the user opens the boot screen.
Set to False for sources that require credentials (they will appear in the
list but be disabled/greyed out until the user explicitly enables them and
sets the required env vars).
"""

REQUIRED_ENV_VARS: list[str] = []
"""
Names of environment variables that must be present in the environment for
this source to function. The loader checks these at discovery time:

  - If all are set:   source appears as available (checkbox enabled).
  - If any are missing: source appears as unavailable with a "MISSING CREDS"
    badge in the UI; the checkbox is disabled.

Variables should be set in the project's .env file. Document them here so
operators know what to configure:

Example:
    REQUIRED_ENV_VARS = ["MY_SOURCE_API_KEY", "MY_SOURCE_BASE_URL"]
    # MY_SOURCE_API_KEY  — API key obtained from https://example.com/api
    # MY_SOURCE_BASE_URL — Base URL (default: https://api.example.com/v1)
"""


# ── Scrape entry point ────────────────────────────────────────────────────────

def scrape(
    on_progress: Callable[[ScrapeProgress], None],
    on_camera: Callable[[Camera], None],
) -> None:
    """
    Fetch cameras from this source and emit them via callbacks.

    This function is called by the ARGUS scrape orchestrator in a background
    thread. It should run to completion (not return early unless there is
    nothing to fetch or an unrecoverable error occurs).

    Args:
        on_progress:
            Call this to report progress. The orchestrator wraps this callback
            to inject source-level context (source name, source index) before
            broadcasting to SSE clients — you do not need to set those fields.

            Emit ScrapeProgress events with:
              status="running"  — while work is in progress
              status="done"     — when this source has finished (final call)

            The 'done' event is remapped to 'running' by the orchestrator if
            more sources are still queued after this one, so it is safe to
            emit it unconditionally at the end.

            Fields relevant to most sources:
              total_countries     — total units of work (countries, pages, etc.)
              completed_countries — units completed so far
              total_cameras       — cameras collected so far
              current_country_code / current_country_name — current unit label
                                    (repurpose for whatever granularity fits)

        on_camera:
            Call this for every Camera successfully parsed. Cameras are added
            to the in-memory store immediately and appear on the map in real
            time. Do not batch — emit as you go.

    Raises:
        Any unhandled exception propagates to the orchestrator, which will
        broadcast a status="error" event and stop the run. Prefer catching
        exceptions internally and emitting partial results where possible.

    Output format — Camera fields:
        id          str           Required. Unique identifier for this camera.
                                  Use a stable value (e.g. "source:ip:port")
                                  so re-scraping the same source doesn't
                                  duplicate entries in the store.
        lat         float         Required. WGS-84 latitude.
        lng         float         Required. WGS-84 longitude.
        ip          str | None    Host IP address if known.
        country     str | None    Country name (human-readable).
        country_code str | None   ISO 3166-1 alpha-2 code (e.g. "US").
        region      str | None    Region / state / province.
        city        str | None    City name.
        zip         str | None    Postal/ZIP code.
        timezone    str | None    IANA timezone string (e.g. "America/New_York").
        manufacturer str | None   Camera manufacturer/brand if detectable.
        stream_url  str | None    Absolute URL to an MJPEG or snapshot stream.
                                  If present, the live-feed preview in the UI
                                  will offer to proxy it through the server.
    """
    raise NotImplementedError(
        "Replace this stub with your actual scraping logic. "
        "See the docstring above for the full contract."
    )
