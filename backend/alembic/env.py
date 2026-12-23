"""
Alembic environment, configured for autogenerate against the full
model metadata. Reads DATABASE_URL_SYNC (psycopg3) from the
environment / backend/.env and creates the pgvector extension before
running migrations. (UUIDs are generated in Python, so uuid-ossp is
not needed.)
"""
import os
import sys
from logging.config import fileConfig
from pathlib import Path

from alembic import context
from dotenv import load_dotenv
from sqlalchemy import engine_from_config, pool, text

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
load_dotenv(Path(__file__).resolve().parents[1] / ".env")

from app.models import Base  # noqa: E402

config = context.config

database_url = os.environ.get("DATABASE_URL_SYNC")
if not database_url:
    raise RuntimeError(
        "DATABASE_URL_SYNC is not set. Add your Neon sync connection "
        "string (postgresql+psycopg://...) to backend/.env first."
    )
config.set_main_option("sqlalchemy.url", database_url)

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    context.configure(
        url=database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        compare_server_default=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def _run_with_connection(connection) -> None:
    connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
    connection.commit()

    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
        compare_server_default=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def _psycopg_available() -> bool:
    """psycopg's bundled libpq DLL can be refused on Windows (Smart App
    Control / "An Application Control policy has blocked this file").
    Set ALEMBIC_USE_ASYNCPG=1 to skip psycopg on purpose."""
    if os.environ.get("ALEMBIC_USE_ASYNCPG") == "1":
        return False
    try:
        import psycopg  # noqa: F401
    except ImportError as exc:
        print(f"psycopg unavailable ({exc.__class__.__name__}); migrating via asyncpg / DATABASE_URL.")
        return False
    return True


async def _run_migrations_asyncpg() -> None:
    from sqlalchemy.ext.asyncio import create_async_engine

    async_url = os.environ.get("DATABASE_URL")
    if not async_url:
        raise RuntimeError("DATABASE_URL (postgresql+asyncpg://...) is not set in backend/.env.")
    engine = create_async_engine(async_url, poolclass=pool.NullPool)
    try:
        async with engine.connect() as connection:
            await connection.run_sync(_run_with_connection)
    finally:
        await engine.dispose()


def run_migrations_online() -> None:
    if not _psycopg_available():
        import asyncio

        asyncio.run(_run_migrations_asyncpg())
        return

    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        _run_with_connection(connection)


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
