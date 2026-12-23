"""shared inbox: priority, star, archive, snooze, SLA timestamps,
closing notes, collaborators, idempotent sends, conversation timeline

Revision ID: c3e8a1f4d2b6
Revises: b7d41c9e2a10
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c3e8a1f4d2b6"
down_revision: Union[str, None] = "b7d41c9e2a10"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _columns(table: str) -> set[str]:
    return {c["name"] for c in sa.inspect(op.get_bind()).get_columns(table)}


def _indexes(table: str) -> set[str]:
    return {i["name"] for i in sa.inspect(op.get_bind()).get_indexes(table)}


CONV_COLUMNS = [
    sa.Column("priority", sa.String(16), server_default="none", nullable=False),
    sa.Column("is_starred", sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column("is_archived", sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column("snoozed_until", sa.DateTime(timezone=True), nullable=True),
    sa.Column("snooze_note", sa.String(255), nullable=True),
    sa.Column("last_inbound_at", sa.DateTime(timezone=True), nullable=True),
    sa.Column("last_outbound_at", sa.DateTime(timezone=True), nullable=True),
    sa.Column("first_response_at", sa.DateTime(timezone=True), nullable=True),
    sa.Column("closing_note", sa.Text(), nullable=True),
    sa.Column("resolution_category", sa.String(64), nullable=True),
    sa.Column("collaborator_ids", postgresql.JSONB(astext_type=sa.Text()),
              server_default=sa.text("'[]'::jsonb"), nullable=False),
]


def upgrade() -> None:
    existing = _columns("conversations")
    for col in CONV_COLUMNS:
        if col.name not in existing:
            op.add_column("conversations", col)

    if "ix_conversations_ws_agent" not in _indexes("conversations"):
        op.create_index("ix_conversations_ws_agent", "conversations", ["workspace_id", "assigned_agent_id"])

    # Backfill the SLA clocks from message history so "Unreplied" and
    # waiting times are right for conversations that already exist.
    op.execute("""
        UPDATE conversations c SET
          last_inbound_at  = (SELECT max(m.created_at) FROM messages m
                              WHERE m.conversation_id = c.id AND m.direction = 'inbound'),
          last_outbound_at = (SELECT max(m.created_at) FROM messages m
                              WHERE m.conversation_id = c.id AND m.direction = 'outbound'),
          first_response_at = (SELECT min(m.created_at) FROM messages m
                              WHERE m.conversation_id = c.id AND m.direction = 'outbound'
                                AND m.sent_by_id IS NOT NULL)
        WHERE c.last_inbound_at IS NULL
    """)

    if "client_message_id" not in _columns("messages"):
        op.add_column("messages", sa.Column("client_message_id", sa.String(64), nullable=True))
    if "ix_messages_client_message_id" not in _indexes("messages"):
        op.create_index("ix_messages_client_message_id", "messages", ["client_message_id"])

    if "conversation_events" not in sa.inspect(op.get_bind()).get_table_names():
        op.create_table(
            "conversation_events",
            sa.Column("id", sa.UUID(), nullable=False),
            sa.Column("workspace_id", sa.UUID(), nullable=False),
            sa.Column("conversation_id", sa.UUID(), nullable=False),
            sa.Column("actor_id", sa.UUID(), nullable=True),
            sa.Column("event_type", sa.String(32), nullable=False),
            sa.Column("data", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
            sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE",
                                    name="fk_conversation_events_workspace_id_workspaces"),
            sa.ForeignKeyConstraint(["conversation_id"], ["conversations.id"], ondelete="CASCADE",
                                    name="fk_conversation_events_conversation_id_conversations"),
            sa.ForeignKeyConstraint(["actor_id"], ["users.id"], ondelete="SET NULL",
                                    name="fk_conversation_events_actor_id_users"),
            sa.PrimaryKeyConstraint("id", name="pk_conversation_events"),
        )
        op.create_index("ix_conversation_events_workspace_id", "conversation_events", ["workspace_id"])
        op.create_index("ix_conversation_events_conv_created", "conversation_events",
                        ["conversation_id", "created_at"])


def downgrade() -> None:
    op.drop_table("conversation_events")
    op.drop_index("ix_messages_client_message_id", table_name="messages")
    op.drop_column("messages", "client_message_id")
    op.drop_index("ix_conversations_ws_agent", table_name="conversations")
    for col in CONV_COLUMNS:
        op.drop_column("conversations", col.name)
