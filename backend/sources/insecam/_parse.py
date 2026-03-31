"""
sources/insecam/_parse.py
─────────────────────────
HTML extraction helpers for Insecam pages.
Private to the Insecam source — do not import from outside this package.

Design notes:
- Every helper returns None on failure; callers decide what to do.
- String splitting throughout; no regex and no HTML parser — the site
  structure is simple enough that splits are readable and sufficient.
"""

from __future__ import annotations


# ── Country list ─────────────────────────────────────────────────────────────

def parse_page_count(html: str) -> int:
    """
    Extract the total number of paginator pages from a by-country listing.
    Returns 1 when the JS pagenavigator call is absent (single-page result).
    """
    marker = 'pagenavigator("?page=", '
    if marker not in html:
        return 1
    try:
        return int(html.split(marker)[1].split(",")[0])
    except (IndexError, ValueError):
        return 1


def parse_camera_ids(html: str) -> list[str]:
    """
    Extract all camera IDs from a by-country listing page.
    IDs appear as href fragments: /en/view/<id>/
    """
    ids: list[str] = []
    parts = html.split("/en/view/")
    # parts[0] is everything before the first match; skip it
    for part in parts[1:]:
        cam_id = part.split('/"')[0].strip()
        if cam_id.isdigit():
            ids.append(cam_id)
    return ids


# ── Camera detail page ────────────────────────────────────────────────────────

def _anchor_text_after(html: str, label: str) -> str | None:
    """
    Shared pattern for fields rendered as:
        Label: <a title="value">value</a>
    Returns the anchor text, or None when the pattern is absent.
    """
    try:
        fragment = html.split(f"{label}:")[1]
        return fragment.split('title="')[1].split('">')[1].split("</a>")[0].strip() or None
    except IndexError:
        return None


def _plain_text_after(html: str, label: str) -> str | None:
    """
    Shared pattern for plain-text fields rendered as:
        Label: <span ...>\\n  value\\n</span>
    """
    try:
        fragment = html.split(f"{label}:")[1]
        value = fragment.split('">\n')[1].split("\n")[0].strip()
        return value or None
    except IndexError:
        return None


def parse_camera_detail(html: str) -> dict | None:
    """
    Parse all extractable fields from a camera detail page.

    Returns None if latitude or longitude cannot be parsed (those two
    fields are required for map placement and are the minimum viable record).
    Returns a plain dict so the scraper can extend/validate via Pydantic.
    """
    lat = _parse_float(_plain_text_after(html, "Latitude"))
    lng = _parse_float(_plain_text_after(html, "Longitude"))
    if lat is None or lng is None:
        return None

    stream_url = _parse_stream_url(html)
    return {
        "country":      _anchor_text_after(html, "Country"),
        "region":       _anchor_text_after(html, "Region"),
        "city":         _anchor_text_after(html, "City"),
        "timezone":     _anchor_text_after(html, "Timezone"),
        "manufacturer": _anchor_text_after(html, "Manufacturer"),
        "zip":          _plain_text_after(html, "ZIP"),
        "lat":          lat,
        "lng":          lng,
        "stream_url":   stream_url,
        "ip":           _ip_from_stream_url(stream_url),
    }


def _parse_float(value: str | None) -> float | None:
    if value is None:
        return None
    try:
        return float(value)
    except ValueError:
        return None


def _parse_stream_url(html: str) -> str | None:
    """
    Extract the stream/snapshot URL from the inline JS that sets image0.src.
    Returns None when absent.
    """
    try:
        return html.split("image0")[1].split('src="')[1].split('"')[0] or None
    except IndexError:
        return None


def _ip_from_stream_url(stream_url: str | None) -> str | None:
    """
    Extract the host IP from a stream URL of the form http://IP:port/path.
    Returns None when the URL is absent or cannot be parsed.
    """
    if not stream_url:
        return None
    try:
        host_part = stream_url.split("://")[1].split("/")[0]
        return host_part.split(":")[0] or None
    except IndexError:
        return None
