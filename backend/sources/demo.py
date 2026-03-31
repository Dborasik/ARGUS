"""
sources/demo.py
───────────────
ARGUS source: Demo

Emits a single hardcoded camera pointed at a public photo feed.
Used to verify that the sources system loads, discovers, and runs
a source end-to-end without requiring any real scraping target.

Safe to delete — leaves no trace in any other part of the codebase.
"""

from __future__ import annotations

import time
from collections.abc import Callable

from models.camera import Camera, ScrapeProgress

# ── Source metadata ───────────────────────────────────────────────────────────

SOURCE_ID = "demo"
SOURCE_NAME = "Demo"
SOURCE_DESCRIPTION = "Single fake camera for testing the source system — safe to delete"
SOURCE_ENABLED_DEFAULT = False   # opt-in only; won't pollute real scrape runs
REQUIRED_ENV_VARS: list[str] = []


# ── Scrape entry point ────────────────────────────────────────────────────────

def scrape(
    on_progress: Callable[[ScrapeProgress], None],
    on_camera: Callable[[Camera], None],
) -> None:
    on_progress(ScrapeProgress(
        total_countries=1,
        completed_countries=0,
        total_cameras=0,
        current_country_code="AT",
        current_country_name="Austria",
        status="running",
    ))

    time.sleep(0.5)  # simulate a tiny bit of "work"

    on_camera(Camera(
        id="demo-001",
        ip="149.154.167.220",
        country="Austria",
        country_code="AT",
        region="Vienna",
        city="Vienna",
        zip="1010",
        timezone="Europe/Vienna",
        manufacturer="ARGUS Demo",
        lat=48.2082,
        lng=16.3738,
        # A painting from the Kunsthistorisches Museum, Vienna — public domain.
        # Vermeer's "The Art of Painting", permanently housed there.
        stream_url="https://sample-files.com/downloads/images/jpg/landscape_hires_4000x2667_6.83mb.jpg",
    ))

    on_progress(ScrapeProgress(
        total_countries=1,
        completed_countries=1,
        total_cameras=1,
        status="done",
    ))
