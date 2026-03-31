"""
tests/unit/test_ai_queue.py
────────────────────────────
Unit tests for ai/queue.py (AnalysisQueue).

These tests exercise the queue's public API entirely in-memory — no workers
are started, no real AI calls are made, and no database is touched.

Covered:
  - add()     — queuing, skip-if-pending/processing, re-queue done/failed
  - remove()  — removes pending; ignores processing/done/failed/missing
  - clear()   — removes all pending; leaves processing entries intact
  - get_status() — reflects state counts and running flag accurately
  - SSE subscribe / unsubscribe lifecycle
"""

import pytest

from ai.queue import AnalysisQueue


# ── Fixtures ──────────────────────────────────────────────────────────────────

@pytest.fixture
def q() -> AnalysisQueue:
    """Return a fresh AnalysisQueue for each test (workers never started)."""
    return AnalysisQueue()


# ── add() ─────────────────────────────────────────────────────────────────────

class TestAdd:
    def test_adds_new_cameras_and_returns_count(self, q):
        n = q.add(["cam:1", "cam:2", "cam:3"])
        assert n == 3

    def test_status_reflects_pending_count(self, q):
        q.add(["cam:1", "cam:2"])
        s = q.get_status()
        assert s["pending"] == 2

    def test_skips_already_pending_camera(self, q):
        q.add(["cam:1"])
        n = q.add(["cam:1"])  # second add should be skipped
        assert n == 0
        assert q.get_status()["pending"] == 1

    def test_requeues_done_camera(self, q):
        q.add(["cam:1"])
        # Force state to done without running a worker
        q._entries["cam:1"].state = "done"
        n = q.add(["cam:1"])
        assert n == 1
        assert q.get_status()["pending"] == 1

    def test_requeues_failed_camera(self, q):
        q.add(["cam:1"])
        q._entries["cam:1"].state = "failed"
        n = q.add(["cam:1"])
        assert n == 1

    def test_skips_processing_camera(self, q):
        q.add(["cam:1"])
        q._entries["cam:1"].state = "processing"
        n = q.add(["cam:1"])
        assert n == 0

    def test_mixed_batch(self, q):
        q.add(["cam:1", "cam:2"])
        q._entries["cam:1"].state = "done"
        # cam:2 is still pending → skipped; cam:1 is done → re-queued; cam:3 is new
        n = q.add(["cam:1", "cam:2", "cam:3"])
        assert n == 2  # cam:1 (re-queue) + cam:3 (new)


# ── remove() ──────────────────────────────────────────────────────────────────

class TestRemove:
    def test_removes_pending_camera(self, q):
        q.add(["cam:1"])
        removed = q.remove("cam:1")
        assert removed is True
        assert q.get_status()["pending"] == 0

    def test_returns_false_for_unknown_camera(self, q):
        assert q.remove("cam:ghost") is False

    def test_returns_false_for_processing_camera(self, q):
        q.add(["cam:1"])
        q._entries["cam:1"].state = "processing"
        assert q.remove("cam:1") is False

    def test_returns_false_for_done_camera(self, q):
        q.add(["cam:1"])
        q._entries["cam:1"].state = "done"
        assert q.remove("cam:1") is False

    def test_returns_false_for_failed_camera(self, q):
        q.add(["cam:1"])
        q._entries["cam:1"].state = "failed"
        assert q.remove("cam:1") is False

    def test_removes_only_specified_camera(self, q):
        q.add(["cam:1", "cam:2", "cam:3"])
        q.remove("cam:2")
        s = q.get_status()
        assert s["pending"] == 2


# ── clear() ───────────────────────────────────────────────────────────────────

class TestClear:
    def test_clears_all_pending(self, q):
        q.add(["cam:1", "cam:2", "cam:3"])
        removed = q.clear()
        assert removed == 3
        assert q.get_status()["pending"] == 0

    def test_does_not_affect_processing_entries(self, q):
        q.add(["cam:1", "cam:2"])
        q._entries["cam:1"].state = "processing"
        removed = q.clear()
        assert removed == 1
        assert q.get_status()["processing"] == 1

    def test_returns_zero_when_queue_empty(self, q):
        assert q.clear() == 0

    def test_does_not_affect_done_or_failed(self, q):
        q.add(["cam:1", "cam:2"])
        q._entries["cam:1"].state = "done"
        q._entries["cam:2"].state = "failed"
        removed = q.clear()
        assert removed == 0
        s = q.get_status()
        assert s["done"] == 1
        assert s["failed"] == 1


# ── get_status() ──────────────────────────────────────────────────────────────

class TestGetStatus:
    def test_initial_status_all_zeros(self, q):
        s = q.get_status()
        assert s["pending"] == 0
        assert s["processing"] == 0
        assert s["done"] == 0
        assert s["failed"] == 0
        assert s["running"] is False

    def test_reflects_mixed_states(self, q):
        q.add(["a", "b", "c", "d", "e"])
        q._entries["b"].state = "processing"
        q._entries["c"].state = "done"
        q._entries["d"].state = "done"
        q._entries["e"].state = "failed"
        s = q.get_status()
        assert s["pending"] == 1
        assert s["processing"] == 1
        assert s["done"] == 2
        assert s["failed"] == 1

    def test_running_false_before_start(self, q):
        assert q.get_status()["running"] is False

    def test_workers_key_present(self, q):
        s = q.get_status()
        assert "workers" in s
        assert isinstance(s["workers"], int)


# ── subscribe / unsubscribe ───────────────────────────────────────────────────

class TestSubscribe:
    def test_subscribe_returns_queue_and_callable(self, q):
        import asyncio
        sse_q, unsubscribe = q.subscribe()
        assert callable(unsubscribe)
        assert isinstance(sse_q, asyncio.Queue)

    def test_unsubscribe_removes_from_sse_queues(self, q):
        _, unsub = q.subscribe()
        assert len(q._sse_queues) == 1
        unsub()
        assert len(q._sse_queues) == 0

    def test_multiple_subscribers(self, q):
        _, u1 = q.subscribe()
        _, u2 = q.subscribe()
        assert len(q._sse_queues) == 2
        u1()
        assert len(q._sse_queues) == 1
        u2()
        assert len(q._sse_queues) == 0

    def test_double_unsubscribe_is_safe(self, q):
        _, unsub = q.subscribe()
        unsub()
        unsub()  # should not raise
        assert len(q._sse_queues) == 0
