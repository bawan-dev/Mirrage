"""FastAPI application entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.app.agent_routes import router as agent_router
from backend.app.identity_routes import router as identity_router
from backend.app.local_assistant import router as local_assistant_router
from backend.app.local_core_routes import router as local_core_router
from backend.app.local_household import router as local_household_router
from backend.app.local_household_bootstrap import (
    router as local_household_bootstrap_router,
)
from backend.app.local_news import router as local_news_router
from backend.app.local_passkey import router as local_passkey_router
from backend.app.local_speech import router as local_speech_router
from backend.app.local_vision import router as local_vision_router
from backend.app.local_voice import router as local_voice_router
from backend.app.local_weather import router as local_weather_router
from backend.app.logging_config import configure_logging
from backend.app.mirrage_core import configured_core
from backend.app.relationship_routes import router as relationship_router
from backend.app.routes import router
from backend.app.services.startup import run_startup_validation
from backend.app.services.wake_engine import wake_engine_service
from backend.app.settings import settings


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    configure_logging()
    run_startup_validation()
    core = configured_core()
    _app.state.mirrage_core = core
    wake_engine_service.start()
    try:
        if core:
            core.start()
        yield
    finally:
        if core:
            await core.stop()
        _app.state.mirrage_core = None
        wake_engine_service.stop()


app = FastAPI(
    title="Mirrage API",
    version=settings.app_version,
    description="Backend API for the Mirrage smart mirror system.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)
app.include_router(identity_router)
app.include_router(relationship_router)
app.include_router(agent_router)
app.include_router(local_voice_router)
app.include_router(local_vision_router)
app.include_router(local_speech_router)
app.include_router(local_weather_router)
app.include_router(local_assistant_router)
app.include_router(local_news_router)
app.include_router(local_passkey_router)
app.include_router(local_household_router)
app.include_router(local_household_bootstrap_router)
app.include_router(local_core_router)
