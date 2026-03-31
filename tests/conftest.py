# tests/conftest.py
# DATABASE_URL must be set before any backend import so pydantic-settings reads
# it when Settings() is first instantiated. Using in-memory SQLite for tests
# ensures zero file I/O and full isolation.
#
# sys.path is handled by pytest.ini `pythonpath = backend`.

import os

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
