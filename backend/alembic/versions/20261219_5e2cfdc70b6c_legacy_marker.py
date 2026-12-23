"""legacy marker (old 'initial_full_schema' id)

Keeps the revision id used by the old partial migration so databases
already stamped with it can still upgrade. Re-applies the idempotent
baseline (no-op on a complete database).

Revision ID: 5e2cfdc70b6c
Revises: f87c015b78d8
"""
from typing import Sequence, Union

import importlib.util
from pathlib import Path

revision: str = "5e2cfdc70b6c"
down_revision: Union[str, None] = "f87c015b78d8"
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
