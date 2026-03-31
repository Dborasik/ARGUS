"""
config.py
─────────
Application configuration loaded from environment variables.
All tuneable values live here; no magic numbers elsewhere.
"""

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # ── Scraper ──────────────────────────────────────────────────────────────
    insecam_base_url: str = "http://insecam.org"
    scraper_workers: int = 10           # Concurrent HTTP workers per country
    scraper_request_timeout: int = 15   # Seconds before a request is abandoned
    scraper_retry_count: int = 3
    scraper_retry_backoff: float = 0.5

    # Rate-limiting guard: sleep between per-country page-fetches (seconds).
    # Set to 0 to disable; increase if Insecam starts blocking.
    scraper_page_delay: float = 0.2

    # ── Database ──────────────────────────────────────────────────────────────
    database_url: str = "sqlite:///./argus.db"

    # ── API ───────────────────────────────────────────────────────────────────
    api_host: str = "0.0.0.0"
    api_port: int = 8000
    cors_origins: list[str] = ["http://localhost:5173", "http://localhost:3000"]

    # ── AI features (opt-in — off by default) ────────────────────────────────
    # Set AI_ENABLED=true in .env to activate. Requires a valid api key.
    ai_enabled: bool = False
    openai_api_key: str = ""
    # Compatible with any OpenAI-format endpoint: OpenAI, Ollama, LiteLLM, etc.
    openai_base_url: str = "https://api.openai.com/v1"
    # Vision model used for scene analysis (must support image input).
    ai_scene_model: str = "gpt-4o-mini"
    # Text model used for intelligence briefs.
    ai_intel_model: str = "gpt-4.1-mini"
    # Number of concurrent workers in the analysis queue.
    ai_queue_workers: int = 3

    # ── HTTP headers sent with every Insecam request ─────────────────────────
    # Mimics a standard browser to reduce likelihood of being blocked.
    request_user_agent: str = (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/124.0.0.0 Safari/537.36"
    )

    model_config = SettingsConfigDict(
        # Check backend/.env first, then project-root .env (one level up).
        # This handles both "cd backend && uvicorn main:app" and Docker env vars.
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
    )


settings = Settings()

# Convenience dict used by the requests layer
REQUEST_HEADERS: dict[str, str] = {
    "User-Agent": settings.request_user_agent,
    "Accept-Language": "en-US,en;q=0.9",
}
