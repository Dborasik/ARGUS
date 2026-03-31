"""
ai/client.py
────────────
OpenAI-compatible async client factory.

All AI operations obtain their client through get_client() — never by
instantiating AsyncOpenAI directly. This ensures a single shared connection
pool and makes the API key/base URL configurable from one place (config.py).

The client is lazily initialised on first call and reused for the lifetime of
the process. Compatible with any OpenAI-format endpoint: OpenAI, Ollama,
LiteLLM, Azure OpenAI, etc. — just set OPENAI_BASE_URL in .env.
"""

from __future__ import annotations

from openai import AsyncOpenAI

from config import settings

_client: AsyncOpenAI | None = None


def get_client() -> AsyncOpenAI:
    """
    Return the shared AsyncOpenAI client, creating it on first call.

    api_key and base_url are read from settings so they can be overridden via
    environment variables without touching code.
    """
    global _client
    if _client is None:
        _client = AsyncOpenAI(
            api_key=settings.openai_api_key or "not-set",
            base_url=settings.openai_base_url,
        )
    return _client
