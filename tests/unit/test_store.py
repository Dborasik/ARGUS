"""
tests/unit/test_store.py
─────────────────────────
Unit tests for api/store.py (CameraStore).
Pure in-memory; no HTTP.
"""

from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

from api.store import CameraStore
from db.init_db import init_db
from db.models import CameraRow, ScrapeProgressRow
from models.camera import Camera, ScrapeProgress


def _make_test_engine():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    init_db(engine)
    return engine


def _cam(id_: str, lat: float = 0.0, lng: float = 0.0) -> Camera:
    return Camera(id=id_, lat=lat, lng=lng)


class TestCameraStore:
    def setup_method(self):
        self.store = CameraStore()

    def test_add_and_get(self):
        cam = _cam('1')
        self.store.add(cam)
        assert self.store.get('1') == cam

    def test_get_missing_returns_none(self):
        assert self.store.get('nope') is None

    def test_all_returns_list(self):
        self.store.add(_cam('a'))
        self.store.add(_cam('b'))
        ids = {c.id for c in self.store.all()}
        assert ids == {'a', 'b'}

    def test_add_overwrites_same_id(self):
        self.store.add(_cam('x', lat=1.0))
        self.store.add(_cam('x', lat=2.0))
        assert self.store.get('x').lat == 2.0
        assert self.store.count() == 1

    def test_clear(self):
        self.store.add(_cam('z'))
        self.store.clear()
        assert self.store.count() == 0

    def test_set_progress_updates_scrape_running(self):
        p = ScrapeProgress(
            total_countries=10, completed_countries=2,
            total_cameras=50, status='running',
        )
        self.store.set_progress(p)
        assert self.store.scrape_running is True

    def test_set_progress_done_clears_running(self):
        p = ScrapeProgress(
            total_countries=10, completed_countries=10,
            total_cameras=200, status='done',
        )
        self.store.set_progress(p)
        assert self.store.scrape_running is False


class TestCameraStoreWithDB:
    def setup_method(self):
        self.store = CameraStore()
        self.store.connect(_make_test_engine())

    def test_add_writes_to_db(self):
        self.store.add(_cam('db1', lat=10.0, lng=20.0))
        with self.store._Session() as s:
            assert s.get(CameraRow, 'db1') is not None

    def test_clear_source_removes_only_that_source(self):
        self.store.add(_cam('src1:cam1'))
        self.store.add(_cam('src2:cam1'))
        self.store.clear_source('src1')
        assert self.store.get('src1:cam1') is None
        assert self.store.get('src2:cam1') is not None
        with self.store._Session() as s:
            assert s.get(CameraRow, 'src1:cam1') is None
            assert s.get(CameraRow, 'src2:cam1') is not None

    def test_progress_persists(self):
        p = ScrapeProgress(
            total_countries=5, completed_countries=5,
            total_cameras=100, status='done',
            started_at='2025-01-01T00:00:00+00:00',
            finished_at='2025-01-01T01:00:00+00:00',
        )
        self.store.set_progress(p)
        with self.store._Session() as s:
            row = s.get(ScrapeProgressRow, 1)
        assert row.status == 'done'
        assert row.started_at == '2025-01-01T00:00:00+00:00'

    def test_ghost_running_reset_on_connect(self):
        with self.store._Session() as s:
            s.merge(ScrapeProgressRow(
                row_id=1, total_countries=0,
                completed_countries=0, total_cameras=0, status='running',
            ))
            s.commit()
        store2 = CameraStore()
        store2.connect(self.store._engine)
        assert store2.progress.status == 'done'
        assert store2.scrape_running is False

    def test_connect_idempotent(self):
        self.store.add(_cam('x'))
        self.store.connect(_make_test_engine())  # second call — no-op
        assert self.store.get('x') is not None   # still on original engine
