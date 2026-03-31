"""
tests/integration/test_routes.py
──────────────────────────────────
Integration tests for FastAPI routes.
Uses httpx AsyncClient with ASGITransport — no live HTTP or Insecam calls.
The scrape background thread is patched out.
"""

import pytest
import pytest_asyncio
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool
from unittest.mock import patch
from httpx import AsyncClient, ASGITransport

from api.app import create_app
from api.store import camera_store
from db.init_db import init_db
from models.camera import Camera


@pytest.fixture(scope="session", autouse=True)
def wire_test_db():
    """
    Wire the global camera_store to an in-memory SQLite engine for the
    entire test session. connect() idempotency means the lifespan's call
    is a no-op after this fixture runs.
    """
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    init_db(engine)
    camera_store._engine = None   # reset in case lifespan already fired
    camera_store._Session = None
    camera_store.connect(engine)


@pytest.fixture(autouse=True)
def reset_store():
    """Ensure each test starts with a clean store."""
    camera_store.clear()
    camera_store.scrape_running = False
    camera_store.progress = None
    yield
    camera_store.clear()


@pytest_asyncio.fixture()
async def client():
    app = create_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url='http://test'
    ) as c:
        yield c


def _seed(id_: str = '1', **kwargs) -> Camera:
    cam = Camera(id=id_, lat=1.0, lng=2.0, **kwargs)
    camera_store.add(cam)
    return cam


# ── GET /api/cameras ──────────────────────────────────────────────────────────

class TestGetCameras:
    @pytest.mark.asyncio
    async def test_empty(self, client):
        r = await client.get('/api/cameras')
        assert r.status_code == 200
        assert r.json() == []

    @pytest.mark.asyncio
    async def test_returns_seeded_cameras(self, client):
        _seed('10')
        _seed('20')
        r = await client.get('/api/cameras')
        assert r.status_code == 200
        ids = {c['id'] for c in r.json()}
        assert ids == {'10', '20'}


# ── GET /api/cameras/{id} ─────────────────────────────────────────────────────

class TestGetCamera:
    @pytest.mark.asyncio
    async def test_found(self, client):
        _seed('42', manufacturer='Axis')
        r = await client.get('/api/cameras/42')
        assert r.status_code == 200
        assert r.json()['manufacturer'] == 'Axis'

    @pytest.mark.asyncio
    async def test_not_found(self, client):
        r = await client.get('/api/cameras/999')
        assert r.status_code == 404


# ── POST /api/scrape/start ────────────────────────────────────────────────────

class TestStartScrape:
    @pytest.mark.asyncio
    async def test_starts_and_returns_202(self, client):
        with patch('api.routes._run_scrape'):
            r = await client.post('/api/scrape/start')
        assert r.status_code == 202
        assert r.json()['status'] == 'started'

    @pytest.mark.asyncio
    async def test_409_when_already_running(self, client):
        camera_store.scrape_running = True
        r = await client.post('/api/scrape/start')
        assert r.status_code == 409
