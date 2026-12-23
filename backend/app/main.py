"""
FastAPI application entrypoint.

Local dev:  uvicorn app.main:app --reload --port 8000
"""
import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import TimeoutError as RedisTimeoutError
from sqlalchemy.exc import InterfaceError, OperationalError
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.logging import configure_logging, get_logger
from app.core.redis import redis_client
from app.utils.rbac_seed import ensure_rbac_seed

logger = get_logger(__name__)


STARTUP_ATTEMPTS = 5
_TRANSIENT = (
    OSError, TimeoutError, ConnectionError,
    RedisConnectionError, RedisTimeoutError,
    OperationalError, InterfaceError,
)


async def _with_retry(name: str, func) -> None:
    """Run a startup step, retrying with backoff on connection errors.

    Hosted Postgres/Redis (Neon, Redis Cloud) can drop or stall the first
    connection after a network blip or a cold start; one failed attempt
    should not kill the whole server.
    """
    for attempt in range(1, STARTUP_ATTEMPTS + 1):
        try:
            await func()
            return
        except _TRANSIENT as exc:
            if attempt == STARTUP_ATTEMPTS:
                raise
            delay = 2 * attempt
            logger.warning(
                "startup_retry", step=name, attempt=attempt, retry_in_s=delay,
                error=f"{type(exc).__name__}: {exc}",
            )
            await asyncio.sleep(delay)


async def _seed_rbac() -> None:
    # Idempotent — seeds Admin/Manager/Agent roles + permissions on
    # first run, no-op afterwards.
    async with AsyncSessionLocal() as session:
        await ensure_rbac_seed(session)
        await session.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_logging()
    await _with_retry("redis", redis_client.ping)
    await _with_retry("database", _seed_rbac)

    logger.info("startup", environment=settings.ENVIRONMENT)
    yield
    await redis_client.aclose()
    logger.info("shutdown")


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    docs_url="/api/docs" if not settings.is_production else None,
    redoc_url=None,
    openapi_url="/api/openapi.json" if not settings.is_production else None,
    lifespan=lifespan,
)

# Frontend runs separately (Next.js dev server on :3000) — CORS is
# required since frontend and backend are fully decoupled.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://app.deenxconsultancy.com",
        "https://api.deenxconsultancy.com",
        settings.FRONTEND_URL,
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router, prefix="/api/v1")


@app.get("/api/health", tags=["system"])
async def health() -> dict:
    """Liveness probe."""
    return {"status": "ok", "environment": settings.ENVIRONMENT}
