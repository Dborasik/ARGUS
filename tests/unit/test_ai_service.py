"""
tests/unit/test_ai_service.py
─────────────────────────────
Unit tests for ai/service.py (AIService).

All OpenAI API calls and HTTP requests are mocked — no real network or API key
needed. The tests verify:
  - Frame extraction logic (JPEG markers, raw fallback, failure path)
  - analyze_scene: builds the correct message payload and yields streamed chunks
  - brief_camera: builds the correct metadata prompt (with/without scene data)
    and yields streamed chunks
  - Edge-case guards (no stream_url, empty frame)
"""

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from models.camera import Camera

# Helpers ─────────────────────────────────────────────────────────────────────

def _make_camera(**kwargs) -> Camera:
    """Return a minimal valid Camera with AI fields defaulted to None."""
    defaults = dict(
        id="test:001",
        ip="1.2.3.4",
        country="Germany",
        country_code="DE",
        region="Berlin",
        city="Berlin",
        zip=None,
        timezone="Europe/Berlin",
        manufacturer="Axis",
        lat=52.5200,
        lng=13.4050,
        stream_url="http://example.com/video.mjpg",
        scene_description=None,
        scene_analyzed_at=None,
        intel_brief=None,
        intel_brief_generated_at=None,
    )
    defaults.update(kwargs)
    return Camera(**defaults)


def _mock_stream_chunk(content: str):
    """Build a minimal mock stream chunk that mirrors the OpenAI SDK's shape."""
    choice = MagicMock()
    choice.delta.content = content
    chunk = MagicMock()
    chunk.choices = [choice]
    return chunk


async def _async_iter(items):
    """Convert a list to an async iterable."""
    for item in items:
        yield item


# AIService.fetch_frame ───────────────────────────────────────────────────────

def _make_fetch_mocks(raw_chunks: list[bytes] | None):
    """
    Build properly-wired httpx mocks for fetch_frame.

    httpx uses two nested async context managers:
      async with httpx.AsyncClient(...) as client:
          async with client.stream(...) as response:

    mock_client must be a plain MagicMock (not AsyncMock) so that
    mock_client.stream(...) returns a sync object rather than a coroutine.
    __aenter__/__aexit__ on both objects are AsyncMocks.
    """
    mock_response = MagicMock()
    mock_response.raise_for_status = MagicMock()

    if raw_chunks is not None:
        async def _aiter_bytes(chunk_size):
            for chunk in raw_chunks:
                yield chunk

        mock_response.aiter_bytes = _aiter_bytes

    mock_response.__aenter__ = AsyncMock(return_value=mock_response)
    mock_response.__aexit__ = AsyncMock(return_value=None)

    mock_stream_ctx = MagicMock()
    mock_stream_ctx.__aenter__ = AsyncMock(return_value=mock_response)
    mock_stream_ctx.__aexit__ = AsyncMock(return_value=None)

    mock_client = MagicMock()
    mock_client.stream = MagicMock(return_value=mock_stream_ctx)
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    return mock_client


class TestFetchFrame:
    """Tests for AIService.fetch_frame."""

    def setup_method(self):
        from ai.service import AIService
        self.svc = AIService()

    def test_returns_jpeg_from_mjpeg_stream(self):
        """Extracts the first JPEG when SOI/EOI markers are present."""
        jpeg_data = b"\xff\xd8\xff\xe0" + b"\x00" * 50 + b"\xff\xd9"
        raw = b"--boundary\r\nContent-Type: image/jpeg\r\n\r\n" + jpeg_data
        mock_client = _make_fetch_mocks([raw])

        with patch("ai.service.httpx.AsyncClient", return_value=mock_client):
            result = asyncio.run(self.svc.fetch_frame("http://example.com/video.mjpg"))

        assert result is not None
        assert result.startswith(b"\xff\xd8")
        assert result.endswith(b"\xff\xd9")

    def test_returns_none_for_truncated_jpeg(self):
        """SOI present but no EOI means a partial frame — must return None, not corrupt bytes."""
        raw = b"\xff\xd8\xff\xe0" + b"\x00" * 50  # SOI but no EOI (truncated mid-frame)
        mock_client = _make_fetch_mocks([raw])

        with patch("ai.service.httpx.AsyncClient", return_value=mock_client):
            result = asyncio.run(self.svc.fetch_frame("http://example.com/snap.jpg"))

        assert result is None

    def test_returns_raw_bytes_when_no_jpeg_markers(self):
        """Falls back to raw data only when no SOI/EOI markers are present at all."""
        raw = b"\x89PNG\r\n"  # not a JPEG — no markers
        mock_client = _make_fetch_mocks([raw])

        with patch("ai.service.httpx.AsyncClient", return_value=mock_client):
            result = asyncio.run(self.svc.fetch_frame("http://example.com/snap.jpg"))

        assert result == raw

    def test_returns_none_on_http_error(self):
        """Returns None when the HTTP request raises any exception."""
        mock_client = _make_fetch_mocks(None)
        mock_client.stream.side_effect = Exception("connection refused")

        with patch("ai.service.httpx.AsyncClient", return_value=mock_client):
            result = asyncio.run(self.svc.fetch_frame("http://192.0.2.1/video"))

        assert result is None

    def test_returns_none_when_response_empty(self):
        """Returns None when the stream yields no bytes."""
        mock_client = _make_fetch_mocks([])  # empty chunk list

        with patch("ai.service.httpx.AsyncClient", return_value=mock_client):
            result = asyncio.run(self.svc.fetch_frame("http://example.com/video"))

        assert result is None


# AIService.analyze_scene ─────────────────────────────────────────────────────

class TestAnalyzeScene:
    """Tests for AIService.analyze_scene."""

    def setup_method(self):
        from ai.service import AIService
        self.svc = AIService()

    def test_raises_if_no_stream_url(self):
        camera = _make_camera(stream_url=None)
        with pytest.raises(ValueError, match="no stream URL"):
            asyncio.run(_collect(self.svc.analyze_scene(camera)))

    def test_raises_if_frame_fetch_fails(self):
        camera = _make_camera()
        with patch.object(self.svc, "fetch_frame", new=AsyncMock(return_value=None)):
            with pytest.raises(RuntimeError, match="Could not fetch"):
                asyncio.run(_collect(self.svc.analyze_scene(camera)))

    def test_yields_streamed_chunks(self):
        """Collects all delta chunks from the mocked vision model."""
        camera = _make_camera()
        fake_frame = b"\xff\xd8\xff\xd9"  # minimal JPEG
        chunks = ["A parking ", "lot with ", "two cars."]

        mock_stream = _async_iter([_mock_stream_chunk(c) for c in chunks])

        mock_completion = AsyncMock(return_value=mock_stream)
        mock_client = MagicMock()
        mock_client.chat.completions.create = mock_completion

        with patch.object(self.svc, "fetch_frame", new=AsyncMock(return_value=fake_frame)):
            with patch("ai.service.get_client", return_value=mock_client):
                result = asyncio.run(_collect(self.svc.analyze_scene(camera)))

        assert result == "A parking lot with two cars."

    def test_skips_none_deltas(self):
        """Chunks with delta.content = None should be silently skipped."""
        camera = _make_camera()
        fake_frame = b"\xff\xd8\xff\xd9"

        raw_chunks = [
            _mock_stream_chunk(None),
            _mock_stream_chunk("Hello"),
            _mock_stream_chunk(None),
            _mock_stream_chunk(" World"),
        ]

        mock_stream = _async_iter(raw_chunks)
        mock_client = MagicMock()
        mock_client.chat.completions.create = AsyncMock(return_value=mock_stream)

        with patch.object(self.svc, "fetch_frame", new=AsyncMock(return_value=fake_frame)):
            with patch("ai.service.get_client", return_value=mock_client):
                result = asyncio.run(_collect(self.svc.analyze_scene(camera)))

        assert result == "Hello World"

    def test_uses_scene_model_from_settings(self):
        """The vision model used comes from settings.ai_scene_model."""
        camera = _make_camera()
        fake_frame = b"\xff\xd8\xff\xd9"

        mock_client = MagicMock()
        mock_client.chat.completions.create = AsyncMock(return_value=_async_iter([]))
        captured_model = []

        async def _fake_create(**kwargs):
            captured_model.append(kwargs.get("model"))
            return _async_iter([])

        mock_client.chat.completions.create = _fake_create

        with patch.object(self.svc, "fetch_frame", new=AsyncMock(return_value=fake_frame)):
            with patch("ai.service.get_client", return_value=mock_client):
                from config import settings as cfg
                asyncio.run(_collect(self.svc.analyze_scene(camera)))

        assert captured_model and captured_model[0] == cfg.ai_scene_model


# AIService.brief_camera ──────────────────────────────────────────────────────

class TestBriefCamera:
    """Tests for AIService.brief_camera."""

    def setup_method(self):
        from ai.service import AIService
        self.svc = AIService()

    def test_yields_streamed_chunks(self):
        """Collects all delta chunks from the mocked text model."""
        camera = _make_camera()
        chunks = ["This camera ", "is located in Berlin."]

        mock_stream = _async_iter([_mock_stream_chunk(c) for c in chunks])
        mock_client = MagicMock()
        mock_client.chat.completions.create = AsyncMock(return_value=mock_stream)

        with patch("ai.service.get_client", return_value=mock_client):
            result = asyncio.run(_collect(self.svc.brief_camera(camera)))

        assert result == "This camera is located in Berlin."

    def test_prompt_includes_scene_description_when_present(self):
        """Prompt should include scene description + analyzed_at when both are set."""
        camera = _make_camera(
            scene_description="Busy intersection.",
            scene_analyzed_at="2025-01-01T00:00:00+00:00",
        )
        captured_messages = []

        mock_client = MagicMock()

        async def _fake_create(**kwargs):
            captured_messages.extend(kwargs.get("messages", []))
            return _async_iter([])

        mock_client.chat.completions.create = _fake_create

        with patch("ai.service.get_client", return_value=mock_client):
            asyncio.run(_collect(self.svc.brief_camera(camera)))

        user_content = next(m["content"] for m in captured_messages if m["role"] == "user")
        assert "Busy intersection." in user_content
        assert "2025-01-01T00:00:00+00:00" in user_content

    def test_prompt_omits_scene_when_not_present(self):
        """Prompt should NOT include a Scene description line when scene is None."""
        camera = _make_camera(scene_description=None, scene_analyzed_at=None)
        captured_messages = []

        mock_client = MagicMock()

        async def _fake_create(**kwargs):
            captured_messages.extend(kwargs.get("messages", []))
            return _async_iter([])

        mock_client.chat.completions.create = _fake_create

        with patch("ai.service.get_client", return_value=mock_client):
            asyncio.run(_collect(self.svc.brief_camera(camera)))

        user_content = next(m["content"] for m in captured_messages if m["role"] == "user")
        assert "Scene description:" not in user_content

    def test_prompt_includes_all_metadata_fields(self):
        """Ensure every relevant camera field appears in the user prompt."""
        camera = _make_camera()
        captured_messages = []

        mock_client = MagicMock()

        async def _fake_create(**kwargs):
            captured_messages.extend(kwargs.get("messages", []))
            return _async_iter([])

        mock_client.chat.completions.create = _fake_create

        with patch("ai.service.get_client", return_value=mock_client):
            asyncio.run(_collect(self.svc.brief_camera(camera)))

        user_content = next(m["content"] for m in captured_messages if m["role"] == "user")
        assert camera.id in user_content
        assert camera.ip in user_content
        assert camera.country in user_content
        assert camera.manufacturer in user_content


# ── Helpers ───────────────────────────────────────────────────────────────────

async def _collect(gen) -> str:
    """Drain an async generator into a single concatenated string."""
    parts: list[str] = []
    async for chunk in gen:
        parts.append(chunk)
    return "".join(parts)
