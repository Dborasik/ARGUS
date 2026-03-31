"""
ai/service.py
─────────────
Central AI service. All AI operations call methods on the module-level
singleton `ai_service` — no route or utility ever creates an OpenAI client
directly.

Methods:
  analyze_scene(camera)  — stream a scene description from a stream frame
  brief_camera(camera)   — stream an OSINT intelligence brief
"""

from __future__ import annotations

import base64
from collections.abc import AsyncGenerator

import httpx

from ai.client import get_client
from ai.prompts import INTEL_BRIEF_SYSTEM, SCENE_ANALYSIS_SYSTEM
from config import settings
from models.camera import Camera

# Maximum bytes read from a stream when fetching a frame.
# Enough to capture one JPEG from most MJPEG streams without excessive I/O.
_MAX_FRAME_BYTES = 500_000

# Brief generation cap — keeps cost predictable.
_INTEL_MAX_TOKENS = 600
_SCENE_MAX_TOKENS = 256


class AIService:
    """Encapsulates all AI operations for ARGUS."""

    async def fetch_frame(self, stream_url: str) -> bytes | None:
        """
        Fetch a single JPEG frame from a camera stream URL.

        Handles both static JPEG snapshot endpoints and MJPEG multipart streams
        by reading up to _MAX_FRAME_BYTES and extracting the first complete JPEG
        via SOI/EOI markers (0xFF 0xD8 ... 0xFF 0xD9).

        Returns raw JPEG bytes, or None if the fetch fails, the frame is
        incomplete (SOI without matching EOI), or no JPEG is found.
        """
        timeout = httpx.Timeout(connect=5.0, read=10.0, write=None, pool=None)
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                async with client.stream("GET", stream_url) as response:
                    response.raise_for_status()
                    data = b""
                    async for chunk in response.aiter_bytes(chunk_size=8192):
                        data += chunk
                        # Stop after finding a complete JPEG or hitting the cap.
                        if b"\xff\xd9" in data or len(data) >= _MAX_FRAME_BYTES:
                            break
        except Exception:
            return None

        # Extract the first complete JPEG from the buffer.
        start = data.find(b"\xff\xd8")
        end = data.rfind(b"\xff\xd9")
        if start != -1 and end != -1 and end > start:
            return data[start : end + 2]

        # SOI found but no EOI: the frame was truncated (timeout, connection
        # closed mid-frame, or byte cap hit before the frame finished).
        # A partial JPEG will confuse the vision model — fail clean instead.
        if start != -1:
            return None

        # No SOI at all: raw bytes from a non-JPEG or empty response.
        return data if data else None

    async def analyze_scene(
        self,
        camera: Camera,
    ) -> AsyncGenerator[str, None]:
        """
        Stream a scene description for a camera by analysing its stream frame.

        Fetches one frame from camera.stream_url, encodes it as base64, and
        streams a text description from the configured vision model chunk by chunk.

        Raises:
            ValueError: camera has no stream_url.
            RuntimeError: frame could not be fetched.
        """
        if not camera.stream_url:
            raise ValueError(f"Camera {camera.id} has no stream URL")

        frame_bytes = await self.fetch_frame(camera.stream_url)
        if not frame_bytes:
            raise RuntimeError(f"Could not fetch a frame from {camera.stream_url}")

        image_b64 = base64.standard_b64encode(frame_bytes).decode()
        client = get_client()

        stream = await client.chat.completions.create(
            model=settings.ai_scene_model,
            messages=[
                {"role": "system", "content": SCENE_ANALYSIS_SYSTEM},
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "image_url",
                            "image_url": {
                                "url": f"data:image/jpeg;base64,{image_b64}",
                                "detail": "low",
                            },
                        },
                    ],
                },
            ],
            stream=True,
            max_tokens=_SCENE_MAX_TOKENS,
        )

        async for chunk in stream:
            delta = chunk.choices[0].delta.content
            if delta:
                yield delta

    async def brief_camera(
        self,
        camera: Camera,
    ) -> AsyncGenerator[str, None]:
        """
        Stream an OSINT intelligence brief for a camera.

        Builds a structured metadata summary (including scene description and age
        when available) and streams the model's assessment chunk by chunk.
        """
        location_parts = [camera.city, camera.region, camera.country]
        location = ", ".join(p for p in location_parts if p) or "Unknown"

        scene_line = ""
        if camera.scene_description and camera.scene_analyzed_at:
            scene_line = (
                f"\nScene description: {camera.scene_description}"
                f" (analysed: {camera.scene_analyzed_at})"
            )

        user_prompt = (
            f"Camera metadata:\n"
            f"- ID: {camera.id}\n"
            f"- IP: {camera.ip or 'Unknown'}\n"
            f"- Location: {location}\n"
            f"- Country code: {camera.country_code or 'Unknown'}\n"
            f"- Region: {camera.region or 'Unknown'}\n"
            f"- City: {camera.city or 'Unknown'}\n"
            f"- Timezone: {camera.timezone or 'Unknown'}\n"
            f"- Manufacturer: {camera.manufacturer or 'Unknown'}\n"
            f"- Coordinates: {camera.lat:.4f}, {camera.lng:.4f}\n"
            f"- Stream available: {'Yes' if camera.stream_url else 'No'}"
            f"{scene_line}\n\n"
            f"Produce an intelligence brief for this camera."
        )

        client = get_client()

        stream = await client.chat.completions.create(
            model=settings.ai_intel_model,
            messages=[
                {"role": "system", "content": INTEL_BRIEF_SYSTEM},
                {"role": "user", "content": user_prompt},
            ],
            stream=True,
            max_tokens=_INTEL_MAX_TOKENS,
        )

        async for chunk in stream:
            delta = chunk.choices[0].delta.content
            if delta:
                yield delta


# Module-level singleton — import this, not the class.
ai_service = AIService()
