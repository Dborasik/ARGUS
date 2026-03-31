"""
api/app.py
──────────
FastAPI application factory.

Import ``create_app`` in tests to get a fresh instance; production
entry point (main.py) calls it once.
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from config import settings
from api.routes import router


@asynccontextmanager
async def lifespan(app: FastAPI):
    from db.session import make_engine
    from db.init_db import init_db
    from api.store import camera_store

    engine = make_engine(settings.database_url)
    init_db(engine)
    camera_store.connect(engine)  # no-op if tests already connected the store
    yield
    engine.dispose()


def create_app() -> FastAPI:
    app = FastAPI(
        title="ARGUS — Automated Registry of Global User-accessible Streams",
        description="OSINT camera index — aggregates publicly listed cameras from Insecam.",
        version="1.0.0",
        docs_url="/api/docs",
        redoc_url="/api/redoc",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )

    app.include_router(router, prefix="/api")

    return app
