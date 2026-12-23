"""Repository for Conversations and Messages."""
import uuid
from datetime import datetime, timezone

from sqlalchemy import and_, case, exists, func, or_, select
from sqlalchemy.orm import selectinload
from sqlalchemy.sql.elements import ColumnElement

from app.models.contact import Contact, ContactTag
from app.models.messaging import Conversation, Message
from app.repositories.base import BaseRepository

# Inbox views. Every view except archived/blocked hides archived
# conversations and conversations with blocked contacts.
VIEWS = (
    "all", "mine", "unassigned", "open", "unread", "unreplied", "requested",
    "bot", "snoozed", "closed", "starred", "archived", "blocked",
)


def _contact_loader():
    return selectinload(Conversation.contact).selectinload(Contact.tags)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def view_condition(view: str, user_id: uuid.UUID | None) -> ColumnElement[bool]:
    """SQL condition for one inbox view (the conversations↔contacts
    join must be present in the statement)."""
    now = _now()
    is_open = Conversation.status == "open"
    not_snoozed = or_(Conversation.snoozed_until.is_(None), Conversation.snoozed_until <= now)
    visible = and_(Conversation.is_archived.is_(False), Contact.is_blocked.is_(False))

    if view == "archived":
        return Conversation.is_archived.is_(True)
    if view == "blocked":
        return Contact.is_blocked.is_(True)
    if view == "closed":
        return and_(visible, Conversation.status == "resolved")
    if view == "starred":
        return and_(visible, Conversation.is_starred.is_(True))
    if view == "snoozed":
        return and_(visible, is_open, Conversation.snoozed_until > now)
    if view == "mine":
        mine = Conversation.assigned_agent_id == user_id
        if user_id is not None:
            mine = or_(mine, Conversation.collaborator_ids.contains([str(user_id)]))
        return and_(visible, is_open, not_snoozed, mine)
    if view == "unassigned":
        return and_(visible, is_open, not_snoozed, Conversation.assigned_agent_id.is_(None))
    if view == "unread":
        return and_(visible, is_open, Conversation.unread_count > 0)
    if view == "unreplied":
        return and_(
            visible, is_open, not_snoozed,
            Conversation.last_inbound_at.is_not(None),
            or_(Conversation.last_outbound_at.is_(None),
                Conversation.last_outbound_at < Conversation.last_inbound_at),
        )
    if view == "requested":
        return and_(visible, is_open, Conversation.handling == "requested")
    if view == "bot":
        return and_(visible, is_open, Conversation.handling == "bot")
    if view == "open":
        return and_(visible, is_open, not_snoozed)
    # "all": every open conversation, snoozed included
    return and_(visible, is_open)


class ConversationRepository(BaseRepository[Conversation]):
    model = Conversation

    async def search(
        self,
        workspace_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
        view: str = "all",
        status: str | None = None,
        handling: str | None = None,
        q: str | None = None,
        agent_id: uuid.UUID | None = None,
        unassigned: bool = False,
        priority: str | None = None,
        tag_id: uuid.UUID | None = None,
        lifecycle: str | None = None,
        contact_id: uuid.UUID | None = None,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
        sort: str = "recent",
        page: int = 1,
        page_size: int = 30,
    ) -> tuple[list[Conversation], int]:
        stmt = (
            select(Conversation)
            .join(Contact, Contact.id == Conversation.contact_id)
            .where(Conversation.workspace_id == workspace_id)
        )
        if contact_id is not None:
            # "Previous conversations" of one contact — every status
            stmt = stmt.where(Conversation.contact_id == contact_id)
        elif status:
            stmt = stmt.where(Conversation.status == status)
        else:
            stmt = stmt.where(view_condition(view if view in VIEWS else "all", user_id))

        if handling:
            stmt = stmt.where(Conversation.handling == handling)
        if agent_id is not None:
            stmt = stmt.where(Conversation.assigned_agent_id == agent_id)
        elif unassigned:
            stmt = stmt.where(Conversation.assigned_agent_id.is_(None))
        if priority:
            stmt = stmt.where(Conversation.priority == priority)
        if lifecycle:
            stmt = stmt.where(Contact.status == lifecycle)
        if tag_id is not None:
            stmt = stmt.where(exists().where(
                ContactTag.contact_id == Conversation.contact_id, ContactTag.tag_id == tag_id
            ))
        if date_from is not None:
            stmt = stmt.where(Conversation.last_message_at >= date_from)
        if date_to is not None:
            stmt = stmt.where(Conversation.last_message_at <= date_to)
        if q:
            term = q.strip()
            like = f"%{term}%"
            conds = [
                Contact.name.ilike(like),
                Contact.phone.ilike(f"%{term.lstrip('+').replace(' ', '')}%"),
                Contact.email.ilike(like),
                exists().where(
                    Message.conversation_id == Conversation.id,
                    Message.direction != "note",
                    Message.content.ilike(like),
                ),
            ]
            try:
                conds.append(Contact.id == uuid.UUID(term))
            except ValueError:
                pass
            stmt = stmt.where(or_(*conds))

        count_stmt = select(func.count()).select_from(stmt.order_by(None).subquery())
        total = (await self.db.execute(count_stmt)).scalar_one()

        if sort == "oldest":
            order = [Conversation.last_message_at.asc().nullslast()]
        elif sort == "waiting":
            # longest-waiting customer first
            order = [Conversation.last_inbound_at.asc().nullslast()]
        elif sort == "priority":
            rank = case(
                {"urgent": 0, "high": 1, "medium": 2, "low": 3},
                value=Conversation.priority, else_=4,
            )
            order = [rank.asc(), Conversation.last_message_at.desc().nullslast()]
        else:
            order = [Conversation.last_message_at.desc().nullslast()]

        stmt = (
            stmt.options(_contact_loader())
            .order_by(*order)
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all()), total

    async def view_counts(self, workspace_id: uuid.UUID, user_id: uuid.UUID) -> dict[str, int]:
        """All sidebar badge counts in a single query."""
        cols = [
            func.count().filter(view_condition(v, user_id)).label(v) for v in VIEWS
        ]
        unread_cols = func.coalesce(
            func.sum(Conversation.unread_count).filter(view_condition("open", user_id)), 0
        ).label("unread_messages")
        stmt = (
            select(*cols, unread_cols)
            .select_from(Conversation)
            .join(Contact, Contact.id == Conversation.contact_id)
            .where(Conversation.workspace_id == workspace_id)
        )
        row = (await self.db.execute(stmt)).one()
        return {k: int(v or 0) for k, v in row._mapping.items()}

    async def list_by_workspace(
        self,
        workspace_id: uuid.UUID,
        status: str | None = None,
        handling: str | None = None,
        page: int = 1,
        page_size: int = 30,
    ) -> tuple[list[Conversation], int]:
        """Legacy listing (History page, dashboard)."""
        return await self.search(
            workspace_id, status=status, handling=handling, page=page, page_size=page_size,
            view="all" if status is None else "closed",
        )

    async def get_with_contact(self, conversation_id: uuid.UUID, workspace_id: uuid.UUID) -> Conversation | None:
        result = await self.db.execute(
            select(Conversation)
            .options(_contact_loader())
            .where(Conversation.id == conversation_id)
            .where(Conversation.workspace_id == workspace_id)
        )
        return result.scalar_one_or_none()

    async def get_by_contact(self, contact_id: uuid.UUID, workspace_id: uuid.UUID) -> Conversation | None:
        result = await self.db.execute(
            select(Conversation)
            .where(Conversation.contact_id == contact_id)
            .where(Conversation.workspace_id == workspace_id)
            .where(Conversation.status == "open")
            .order_by(Conversation.created_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()


class MessageRepository(BaseRepository[Message]):
    model = Message

    async def list_by_conversation(
        self,
        conversation_id: uuid.UUID,
        workspace_id: uuid.UUID,
        page: int = 1,
        page_size: int = 50,
    ) -> tuple[list[Message], int]:
        """Oldest-first page (used by AI summary / exports)."""
        count = (
            await self.db.execute(
                select(func.count()).where(
                    Message.conversation_id == conversation_id,
                    Message.workspace_id == workspace_id,
                )
            )
        ).scalar_one()

        stmt = (
            select(Message)
            .where(Message.conversation_id == conversation_id)
            .where(Message.workspace_id == workspace_id)
            .order_by(Message.created_at.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all()), count

    async def latest(
        self,
        conversation_id: uuid.UUID,
        workspace_id: uuid.UUID,
        limit: int = 50,
        before: datetime | None = None,
        include_notes: bool = True,
    ) -> tuple[list[Message], bool]:
        """The newest `limit` messages (optionally older than `before`),
        returned oldest-first, plus whether older ones exist."""
        stmt = (
            select(Message)
            .where(Message.conversation_id == conversation_id)
            .where(Message.workspace_id == workspace_id)
        )
        if before is not None:
            stmt = stmt.where(Message.created_at < before)
        if not include_notes:
            stmt = stmt.where(Message.direction != "note")
        stmt = stmt.order_by(Message.created_at.desc()).limit(limit + 1)
        rows = list((await self.db.execute(stmt)).scalars().all())
        has_more = len(rows) > limit
        rows = rows[:limit]
        rows.reverse()
        return rows, has_more

    async def get_by_wamid(self, wamid: str) -> Message | None:
        result = await self.db.execute(select(Message).where(Message.wamid == wamid))
        return result.scalar_one_or_none()
