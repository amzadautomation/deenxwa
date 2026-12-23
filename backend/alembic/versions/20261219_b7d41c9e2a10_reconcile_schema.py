"""reconcile schema

Brings any database stamped at an older revision up to the full
schema (missing tables / columns / indexes). No-op on a fresh database.

Revision ID: b7d41c9e2a10
Revises: 5e2cfdc70b6c
"""
from typing import Sequence, Union

import importlib.util
from pathlib import Path

revision: str = "b7d41c9e2a10"
down_revision: Union[str, None] = "5e2cfdc70b6c"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _baseline():
    path = Path(__file__).with_name("20261219_f87c015b78d8_baseline_full_schema.py")
    spec = importlib.util.spec_from_file_location("_baseline_f87c015b78d8", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def upgrade() -> None:
    _baseline().apply_schema()


def downgrade() -> None:
    pass
