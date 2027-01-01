"""whatsapp accounts: coexistence flag + sync status

Revision ID: f1b7d3a9c6e2
Revises: e5a2c8d1f9b4
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "f1b7d3a9c6e2"
down_revision: Union[str, None] = "e5a2c8d1f9b4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    cols = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("whatsapp_accounts")}
    if "coexistence" not in cols:
        op.add_column("whatsapp_accounts", sa.Column(
            "coexistence", sa.Boolean(), server_default=sa.text("false"), nullable=False))
    if "coexistence_sync" not in cols:
        op.add_column("whatsapp_accounts", sa.Column(
            "coexistence_sync", postgresql.JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False))


def downgrade() -> None:
    op.drop_column("whatsapp_accounts", "coexistence_sync")
    op.drop_column("whatsapp_accounts", "coexistence")
