"""lead sources + lead events

Revision ID: a7c3e9f2b5d8
Revises: f1b7d3a9c6e2
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "a7c3e9f2b5d8"
down_revision: Union[str, None] = "f1b7d3a9c6e2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _ts():
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


def upgrade() -> None:
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "lead_sources" not in tables:
        op.create_table(
            "lead_sources",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("workspace_id", postgresql.UUID(as_uuid=True),
                      sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("platform", sa.String(32), nullable=False),
            sa.Column("name", sa.String(120), nullable=False),
            sa.Column("token", sa.String(64), nullable=False),
            sa.Column("secret_encrypted", sa.Text()),
            sa.Column("config", postgresql.JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False),
            sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
            sa.Column("lead_count", sa.Integer(), server_default=sa.text("0"), nullable=False),
            sa.Column("last_lead_at", sa.DateTime(timezone=True)),
            sa.Column("last_error", sa.String(500)),
            sa.Column("last_polled_at", sa.DateTime(timezone=True)),
            *_ts(),
        )
        op.create_index("ix_lead_sources_token", "lead_sources", ["token"], unique=True)
    if "lead_events" not in tables:
        op.create_table(
            "lead_events",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("workspace_id", postgresql.UUID(as_uuid=True),
                      sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("source_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("lead_sources.id", ondelete="SET NULL")),
            sa.Column("platform", sa.String(32), nullable=False),
            sa.Column("contact_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("contacts.id", ondelete="SET NULL")),
            sa.Column("external_id", sa.String(128)),
            sa.Column("name", sa.String(255)),
            sa.Column("phone", sa.String(32)),
            sa.Column("email", sa.String(320)),
            sa.Column("city", sa.String(128)),
            sa.Column("campaign", sa.String(255)),
            sa.Column("form_name", sa.String(255)),
            sa.Column("ad_name", sa.String(255)),
            sa.Column("message", sa.Text()),
            sa.Column("fields", postgresql.JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False),
            sa.Column("status", sa.String(16), server_default="new", nullable=False),
            *_ts(),
        )
        op.create_index("ix_lead_events_ws_created", "lead_events", ["workspace_id", "created_at"])
        op.create_index("ix_lead_events_source_created", "lead_events", ["source_id", "created_at"])
        op.create_index("uq_lead_events_source_external", "lead_events", ["source_id", "external_id"],
                        unique=True, postgresql_where=sa.text("external_id IS NOT NULL"))


def downgrade() -> None:
    op.drop_table("lead_events")
    op.drop_table("lead_sources")
