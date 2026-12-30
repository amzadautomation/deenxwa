"""Repository for the AI knowledge base (pgvector similarity search)."""
import re
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.platform import KnowledgeDocument
from app.repositories.base import BaseRepository

_WORD_RE = re.compile(r"[a-z0-9\u0900-\u097f]+")
# Common English + Hinglish filler words that would match every chunk.
_STOP_WORDS = {
    "the", "and", "for", "you", "your", "are", "was", "what", "how", "can", "with",
    "this", "that", "have", "has", "please", "want", "need", "tell", "about", "from",
    "kya", "hai", "hain", "kaise", "kitna", "kitne", "mujhe", "aap", "apka", "aapka",
    "bhai", "sir", "batao", "bataye", "chahiye", "kar", "karo", "raha", "rahe", "nahi",
}


class KnowledgeRepository(BaseRepository[KnowledgeDocument]):
    model = KnowledgeDocument

    async def list_by_workspace(self, workspace_id: uuid.UUID) -> list[KnowledgeDocument]:
        result = await self.db.execute(
            select(KnowledgeDocument)
            .where(KnowledgeDocument.workspace_id == workspace_id)
            .order_by(KnowledgeDocument.created_at.desc())
        )
        return list(result.scalars().all())

    async def total_chars(self, workspace_id: uuid.UUID) -> tuple[int, int]:
        """(chunk count, total characters) of the workspace's knowledge."""
        row = (await self.db.execute(
            select(func.count(KnowledgeDocument.id), func.coalesce(func.sum(func.length(KnowledgeDocument.content)), 0))
            .where(KnowledgeDocument.workspace_id == workspace_id)
        )).one()
        return int(row[0] or 0), int(row[1] or 0)

    async def search_keywords(
        self, workspace_id: uuid.UUID, query: str, limit: int = 5
    ) -> list[KnowledgeDocument]:
        """Full-text OR search over title + content (no embeddings needed)."""
        words = [w for w in _WORD_RE.findall(query.lower()) if len(w) >= 3 and w not in _STOP_WORDS]
        if not words:
            return []
        tsquery = " | ".join(f"{w}:*" for w in dict.fromkeys(words[:12]))
        doc_vec = func.to_tsvector(
            "simple", func.coalesce(KnowledgeDocument.title, "") + " " + KnowledgeDocument.content
        )
        q = func.to_tsquery("simple", tsquery)
        result = await self.db.execute(
            select(KnowledgeDocument)
            .where(KnowledgeDocument.workspace_id == workspace_id)
            .where(doc_vec.op("@@")(q))
            .order_by(func.ts_rank(doc_vec, q).desc())
            .limit(limit)
        )
        return list(result.scalars().all())

    async def search_similar(
        self, workspace_id: uuid.UUID, query_embedding: list[float], limit: int = 5
    ) -> list[KnowledgeDocument]:
        """Cosine-distance nearest neighbours via pgvector's `<=>` operator."""
        result = await self.db.execute(
            select(KnowledgeDocument)
            .where(KnowledgeDocument.workspace_id == workspace_id)
            .where(KnowledgeDocument.embedding.is_not(None))
            .order_by(KnowledgeDocument.embedding.cosine_distance(query_embedding))
            .limit(limit)
        )
        return list(result.scalars().all())
