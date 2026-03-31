"""
sources/__init__.py
───────────────────
ARGUS source loader.

Autodiscovers source plugins from this directory and provides a unified
interface for listing and loading them at runtime.

A source is either:
  - A single Python file:   sources/foo.py
  - A Python package:       sources/foo/__init__.py

Any file or directory whose name starts with '_' is skipped (templates,
private helpers). This means sources/_template.py is never loaded.

Each source module must expose the following module-level attributes:

    SOURCE_ID            str   Unique slug, lowercase with underscores.
                               Must be unique across all installed sources.
    SOURCE_NAME          str   Human-readable display name.
    SOURCE_DESCRIPTION   str   One-line description shown in the UI.
    SOURCE_ENABLED_DEFAULT bool Pre-selected when the user opens the boot screen.
    REQUIRED_ENV_VARS    list[str]
                               Environment variable names that must be set for
                               this source to function. Empty list if none.

Each source module must also expose:

    scrape(on_progress, on_camera) -> None
        Entry point called by the orchestrator. See sources/_template.py for
        the full contract and argument types.
"""

from __future__ import annotations

import importlib
import logging
import os
from pathlib import Path
from types import ModuleType

from pydantic import BaseModel

logger = logging.getLogger(__name__)

_REQUIRED_ATTRS = (
    "SOURCE_ID",
    "SOURCE_NAME",
    "SOURCE_DESCRIPTION",
    "SOURCE_ENABLED_DEFAULT",
    "REQUIRED_ENV_VARS",
    "scrape",
)


class SourceMeta(BaseModel):
    """Metadata for one discovered source, as returned by GET /api/sources."""
    id: str
    name: str
    description: str
    enabled_default: bool
    available: bool
    """True when all REQUIRED_ENV_VARS are present in the environment."""
    missing_env_vars: list[str]
    """Names of missing environment variables; empty when available=True."""


def discover_sources() -> list[SourceMeta]:
    """
    Scan the sources directory and return metadata for every valid source.

    Skips any entry whose name starts with '_'. Wraps each import in a
    try/except so a single broken source file never crashes the API.
    Sources are returned sorted by name.
    """
    sources_dir = Path(__file__).parent
    results: list[SourceMeta] = []

    candidates: list[str] = []
    for path in sources_dir.iterdir():
        if path.name.startswith("_"):
            continue
        if path.is_file() and path.suffix == ".py":
            candidates.append(path.stem)
        elif path.is_dir() and (path / "__init__.py").exists():
            candidates.append(path.name)

    for name in sorted(candidates):
        module_name = f"sources.{name}"
        try:
            mod = importlib.import_module(module_name)
        except Exception:
            logger.warning("sources: failed to import %r — skipping", module_name, exc_info=True)
            continue

        missing_attr = next((a for a in _REQUIRED_ATTRS if not hasattr(mod, a)), None)
        if missing_attr:
            logger.warning(
                "sources: %r is missing required attribute %r — skipping",
                module_name, missing_attr,
            )
            continue

        required_vars: list[str] = mod.REQUIRED_ENV_VARS
        missing_vars = [v for v in required_vars if not os.environ.get(v)]

        results.append(SourceMeta(
            id=mod.SOURCE_ID,
            name=mod.SOURCE_NAME,
            description=mod.SOURCE_DESCRIPTION,
            enabled_default=mod.SOURCE_ENABLED_DEFAULT,
            available=len(missing_vars) == 0,
            missing_env_vars=missing_vars,
        ))

    return results


def load_source(source_id: str) -> ModuleType:
    """
    Return the module for a given source ID.
    Raises KeyError if no source with that ID is found.
    """
    sources_dir = Path(__file__).parent

    for path in sources_dir.iterdir():
        if path.name.startswith("_"):
            continue
        if path.is_file() and path.suffix == ".py":
            name = path.stem
        elif path.is_dir() and (path / "__init__.py").exists():
            name = path.name
        else:
            continue

        module_name = f"sources.{name}"
        try:
            mod = importlib.import_module(module_name)
        except Exception:
            continue

        if getattr(mod, "SOURCE_ID", None) == source_id:
            return mod

    raise KeyError(f"No source found with id={source_id!r}")
