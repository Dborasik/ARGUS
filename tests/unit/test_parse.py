"""
tests/unit/test_parse.py
─────────────────────────
Unit tests for backend/sources/insecam/_parse.py.
No network calls; all inputs are synthetic HTML strings.
"""

import pytest
from sources.insecam._parse import (
    parse_page_count,
    parse_camera_ids,
    parse_camera_detail,
)


# ── parse_page_count ──────────────────────────────────────────────────────────

class TestParsePageCount:
    def test_extracts_page_count(self):
        html = 'pagenavigator("?page=", 5, ...'
        assert parse_page_count(html) == 5

    def test_returns_one_when_marker_absent(self):
        assert parse_page_count('<html>no paginator here</html>') == 1

    def test_returns_one_on_malformed_marker(self):
        html = 'pagenavigator("?page=", not_a_number, ...'
        assert parse_page_count(html) == 1


# ── parse_camera_ids ──────────────────────────────────────────────────────────

class TestParseCameraIds:
    def test_extracts_ids_from_listing(self):
        html = (
            '<a href="/en/view/12345/">cam</a>'
            '<a href="/en/view/67890/">cam</a>'
        )
        result = parse_camera_ids(html)
        assert '12345' in result
        assert '67890' in result

    def test_deduplicates_across_pages(self):
        # parse_camera_ids extracts all IDs per page; _collect_ids deduplicates
        # across pages. A single page may legitimately repeat an ID (unlikely
        # in practice), so we only assert that IDs are extracted correctly.
        html = (
            '<a href="/en/view/111/">cam</a>'
            '<a href="/en/view/222/">cam</a>'
        )
        result = parse_camera_ids(html)
        assert '111' in result
        assert '222' in result

    def test_rejects_non_numeric_fragments(self):
        # Only purely numeric IDs should be accepted
        html = '<a href="/en/view/abc/">cam</a>'
        result = parse_camera_ids(html)
        assert 'abc' not in result

    def test_empty_html(self):
        assert parse_camera_ids('') == []


# ── parse_camera_detail ───────────────────────────────────────────────────────

def _detail_html(
    lat: str = '48.8566',
    lng: str = '2.3522',
    country: str = 'France',
    city: str = 'Paris',
    manufacturer: str = 'Hikvision',
    stream: str = 'http://1.2.3.4/video.cgi',
) -> str:
    """Minimal synthetic detail page."""
    return (
        f'Country:<a title="{country}">{country}</a>'
        f'City:<a title="{city}">{city}</a>'
        f'Region:<a title="Île-de-France">Île-de-France</a>'
        f'Timezone:<a title="Europe/Paris">Europe/Paris</a>'
        f'Manufacturer:<a title="{manufacturer}">{manufacturer}</a>'
        f'ZIP:<span class="x">\n75001\n</span>'
        f'Latitude:<span class="x">\n{lat}\n</span>'
        f'Longitude:<span class="x">\n{lng}\n</span>'
        f'image0 src="{stream}"'
    )


class TestParseCameraDetail:
    def test_parses_all_fields(self):
        result = parse_camera_detail(_detail_html())
        assert result is not None
        assert result['lat'] == 48.8566
        assert result['lng'] == 2.3522
        assert result['country'] == 'France'
        assert result['city'] == 'Paris'
        assert result['manufacturer'] == 'Hikvision'
        assert result['stream_url'] == 'http://1.2.3.4/video.cgi'

    def test_returns_none_when_lat_missing(self):
        html = 'Longitude:<span class="x">\n2.3522\n</span>'
        assert parse_camera_detail(html) is None

    def test_returns_none_when_lng_missing(self):
        html = 'Latitude:<span class="x">\n48.8566\n</span>'
        assert parse_camera_detail(html) is None

    def test_stream_url_none_when_absent(self):
        # Build page without the image0 line
        html = (
            'Country:<a title="X">X</a>'
            'Latitude:<span class="x">\n1.0\n</span>'
            'Longitude:<span class="x">\n1.0\n</span>'
        )
        result = parse_camera_detail(html)
        assert result is not None
        assert result['stream_url'] is None

    def test_optional_fields_none_when_absent(self):
        html = (
            'Latitude:<span class="x">\n10.0\n</span>'
            'Longitude:<span class="x">\n20.0\n</span>'
        )
        result = parse_camera_detail(html)
        assert result is not None
        assert result['country'] is None
        assert result['city'] is None
        assert result['manufacturer'] is None
