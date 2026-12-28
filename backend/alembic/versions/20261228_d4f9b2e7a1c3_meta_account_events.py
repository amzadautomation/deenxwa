"""meta account events: whatsapp account status reason, template quality

Revision ID: d4f9b2e7a1c3
Revises: c3e8a1f4d2b6
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d4f9b2e7a1c3"
down_revision: Union[str, None] = "c3e8a1f4d2b6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _columns(table: str) -> set[str]:
    return {c["name"] for c in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade() -> None:
    wa = _columns("whatsapp_accounts")
    if "status_reason" not in wa:
        op.add_column("whatsapp_accounts", sa.Column("status_reason", sa.Text(), nullable=True))
    if "status_updated_at" not in wa:
        op.add_column("whatsapp_accounts", sa.Column("status_updated_at", sa.DateTime(timezone=True), nullable=True))
    if "quality_score" not in _columns("templates"):
        op.add_column("templates", sa.Column("quality_score", sa.String(16), nullable=True))


def downgrade() -> None:
    op.drop_column("templates", "quality_score")
    op.drop_column("whatsapp_accounts", "status_updated_at")
    op.drop_column("whatsapp_accounts", "status_reason")
