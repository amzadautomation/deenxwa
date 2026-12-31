"""ai settings: custom APIs for the AI "API Request" tool

Revision ID: e5a2c8d1f9b4
Revises: d4f9b2e7a1c3
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "e5a2c8d1f9b4"
down_revision: Union[str, None] = "d4f9b2e7a1c3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    cols = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("ai_settings")}
    if "custom_apis" not in cols:
        op.add_column("ai_settings", sa.Column(
            "custom_apis", postgresql.JSONB(), server_default=sa.text("'[]'::jsonb"), nullable=False))


def downgrade() -> None:
    op.drop_column("ai_settings", "custom_apis")
