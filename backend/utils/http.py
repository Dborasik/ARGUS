"""
utils/http.py
─────────────
Thin wrapper around requests.Session with retry logic and shared headers.
A new session is created per worker thread so there are no cross-thread
shared-state issues.
"""

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from config import REQUEST_HEADERS, settings


def build_session() -> requests.Session:
    """
    Return a Session pre-configured with:
    - Connection/read timeout
    - Automatic retry with exponential back-off on transient failures
    - Shared browser-like headers
    """
    session = requests.Session()
    session.headers.update(REQUEST_HEADERS)

    retry = Retry(
        total=settings.scraper_retry_count,
        backoff_factor=settings.scraper_retry_backoff,
        status_forcelist=[429, 500, 502, 503, 504],
        allowed_methods=["GET"],
        raise_on_status=False,
    )
    adapter = HTTPAdapter(max_retries=retry)
    session.mount("http://", adapter)
    session.mount("https://", adapter)
    return session


def safe_get(url: str) -> requests.Response | None:
    """
    Perform a GET with a fresh session.  Returns None on any exception
    so callers can handle failure without try/except boilerplate.
    """
    try:
        session = build_session()
        return session.get(url, timeout=settings.scraper_request_timeout)
    except Exception:
        return None
