"""
sources/insecam
───────────────
ARGUS source: Insecam (insecam.org)

Scrapes the publicly listed cameras indexed by insecam.org.
No credentials required — Insecam is a publicly accessible site.

Architecture:
  1. fetch_countries()    — GET /en/jsoncountries/ → list[CountryMeta]
  2. _scrape_country()    — paginate listing, collect IDs, fetch detail
                            pages concurrently, yield Camera objects
  3. scrape()             — iterate countries, fire callbacks for the
                            SSE stream and in-memory store

Threading model:
  - The outer country loop runs sequentially to keep the rate of outbound
    connections predictable and avoid triggering blocks.
  - Per-country detail page fetches run in a ThreadPoolExecutor.
  - No shared mutable state between workers; results collected via list().
"""

from __future__ import annotations

import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed

from config import settings
from models.camera import Camera, ScrapeProgress
from utils.http import safe_get
from ._parse import parse_camera_detail, parse_camera_ids, parse_page_count


class _CountryMeta:
    """One entry from the Insecam /en/jsoncountries/ endpoint."""
    __slots__ = ("code", "name", "count")

    def __init__(self, code: str, name: str, count: int) -> None:
        self.code = code
        self.name = name
        self.count = count

# ── Source metadata (required by the ARGUS sources loader) ───────────────────

SOURCE_ID = "insecam"
SOURCE_NAME = "Insecam"
SOURCE_DESCRIPTION = "Publicly listed cameras indexed by insecam.org — no credentials required"
SOURCE_ENABLED_DEFAULT = True
REQUIRED_ENV_VARS: list[str] = []


# ── Country list ─────────────────────────────────────────────────────────────

def _fetch_countries() -> list[_CountryMeta]:
    """
    Fetch the live country list from Insecam.
    Returns an empty list when the endpoint is unreachable.
    """
    url = f"{settings.insecam_base_url}/en/jsoncountries/"
    resp = safe_get(url)
    if resp is None or resp.status_code != 200:
        return []

    try:
        data = resp.json()
    except ValueError:
        return []

    countries: list[_CountryMeta] = []
    for code, meta in data.get("countries", {}).items():
        if code == "-" or not meta.get("count"):
            continue  # skip entries with no cameras
        countries.append(
            _CountryMeta(code=code, name=meta["country"], count=meta["count"])
        )

    # Highest-count first so progress feels fast early on.
    countries.sort(key=lambda c: c.count, reverse=True)
    return countries


# ── Per-country scrape ────────────────────────────────────────────────────────

def _collect_ids(country_code: str) -> list[str]:
    """
    Return deduplicated camera IDs for a country.

    Fetches page 1 once to discover the page count and immediately reuses
    that response for ID extraction, then fetches pages 2..N concurrently.
    """
    first_url = f"{settings.insecam_base_url}/en/bycountry/{country_code}/?page=1"
    resp = safe_get(first_url)
    if resp is None:
        return []

    pages = parse_page_count(resp.text)
    ids: list[str] = list(parse_camera_ids(resp.text))

    if pages > 1:
        remaining = [
            f"{settings.insecam_base_url}/en/bycountry/{country_code}/?page={p}"
            for p in range(2, pages + 1)
        ]
        with ThreadPoolExecutor(max_workers=settings.scraper_workers) as pool:
            futures = {pool.submit(safe_get, url): url for url in remaining}
            for future in as_completed(futures):
                r = future.result()
                if r is not None:
                    ids.extend(parse_camera_ids(r.text))

    seen: set[str] = set()
    deduped: list[str] = []
    for i in ids:
        if i not in seen:
            seen.add(i)
            deduped.append(i)
    return deduped


def _fetch_camera(cam_id: str, country_code: str) -> Camera | None:
    """Fetch and parse a single camera detail page.  Returns None on failure."""
    url = f"{settings.insecam_base_url}/en/view/{cam_id}/"
    resp = safe_get(url)
    if resp is None:
        return None

    fields = parse_camera_detail(resp.text)
    if fields is None:
        return None

    return Camera(id=cam_id, country_code=country_code, **fields)


def _scrape_country(country_code: str) -> list[Camera]:
    """
    Scrape all cameras for one country.
    Returns an empty list on network failure.
    """
    cam_ids = _collect_ids(country_code)
    if not cam_ids:
        return []

    cameras: list[Camera] = []
    with ThreadPoolExecutor(max_workers=settings.scraper_workers) as pool:
        futures = {
            pool.submit(_fetch_camera, cam_id, country_code): cam_id
            for cam_id in cam_ids
        }
        for future in as_completed(futures):
            result = future.result()
            if result is not None:
                cameras.append(result)

    return cameras


# ── Scrape entry point (required by the ARGUS sources loader) ─────────────────

def scrape(
    on_progress: Callable[[ScrapeProgress], None],
    on_camera: Callable[[Camera], None],
) -> None:
    """
    Scrape every country on Insecam and call back for each update.

    Args:
        on_progress: Called after each country completes with a ScrapeProgress.
                     The orchestrator wraps this to inject source-level context
                     before broadcasting — do not call _broadcast_progress directly.
        on_camera:   Called for each successfully parsed Camera as it arrives.
    """
    countries = _fetch_countries()
    total = len(countries)
    camera_count = 0

    for idx, country in enumerate(countries):
        on_progress(
            ScrapeProgress(
                total_countries=total,
                completed_countries=idx,
                total_cameras=camera_count,
                current_country_code=country.code,
                current_country_name=country.name,
                status="running",
            )
        )

        cameras = _scrape_country(country.code)
        for cam in cameras:
            on_camera(cam)
        camera_count += len(cameras)

        if settings.scraper_page_delay > 0:
            time.sleep(settings.scraper_page_delay)

    on_progress(
        ScrapeProgress(
            total_countries=total,
            completed_countries=total,
            total_cameras=camera_count,
            status="done",
        )
    )
