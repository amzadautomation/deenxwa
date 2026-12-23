"""Shared async Redis client — cache, rate limiting, WebSocket pub/sub."""
import redis.asyncio as aioredis
from redis.maint_notifications import MaintNotificationsConfig

from app.core.config import settings

redis_client: aioredis.Redis = aioredis.from_url(
    settings.REDIS_URL,
    encoding="utf-8",
    decode_responses=True,
    max_connections=50,
    # Maintenance push notifications need Redis 8 / Redis Cloud support;
    # on other servers the client only logs a warning, so keep them off.
    maint_notifications_config=MaintNotificationsConfig(enabled=False),
)


async def get_redis() -> aioredis.Redis:
    return redis_client
