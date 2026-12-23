"""
DeenX AI tools for the Inbox (agent assist).

All results are returned to the agent as editable text — nothing here
sends a message to the customer. Uses the workspace's AI Hub provider
(llm_service.assist_complete), so it works with OpenAI, Claude, Gemini,
DeepSeek… whichever the business configured.
"""
import json
import uuid

import httpx
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.logging import get_logger
from app.models.messaging import Message
from app.repositories.conversation_repository import ConversationRepository, MessageRepository
from app.services import llm_service

logger = get_logger(__name__)

STYLE_PROMPTS = {
    "professional": "Rewrite it to sound professional, polite and clear.",
    "friendly": "Rewrite it to sound warm and friendly while staying professional.",
    "shorter": "Make it shorter and more direct, keeping every important detail.",
    "longer": "Expand it slightly with helpful detail, without adding facts that aren't there.",
    "grammar": "Fix spelling, grammar and punctuation only. Keep the wording and language the same.",
}


async def _transcript(db: AsyncSession, workspace_id: uuid.UUID, conversation_id: uuid.UUID,
                      limit: int = 30) -> tuple[str, str]:
    conv = await ConversationRepository(db).get_with_contact(conversation_id, workspace_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    messages, _ = await MessageRepository(db).latest(
        conversation_id, workspace_id, limit=limit, include_notes=False)
    if not messages:
        raise HTTPException(status_code=422, detail="There are no messages in this conversation yet.")
    lines = []
    for m in messages:
        who = "Customer" if m.direction == "inbound" else ("Agent" if m.sent_by_id else "Bot")
        body = m.content or f"[{m.message_type}]"
        if (m.payload or {}).get("transcript"):
            body = f"[voice note] {m.payload['transcript']}"
        lines.append(f"{who}: {body}")
    last_inbound = next((m.content for m in reversed(messages) if m.direction == "inbound" and m.content), "")
    return "\n".join(lines), last_inbound


async def suggest(db: AsyncSession, workspace_id: uuid.UUID, conversation_id: uuid.UUID) -> dict:
    transcript, last_inbound = await _transcript(db, workspace_id, conversation_id, limit=15)
    knowledge = await llm_service.knowledge_context(db, workspace_id, last_inbound) if last_inbound else ""
    system = (
        "You are helping a customer-support agent reply on WhatsApp. Write the agent's next reply to the "
        "customer: short (1-3 sentences), polite, specific, in the same language the customer is using. "
        "Only state facts found in the conversation or the business knowledge; if something is unknown, "
        "offer to check. Return only the reply text, no quotes or labels."
        + knowledge
    )
    text = await llm_service.assist_complete(db, workspace_id, system, f"Conversation:\n{transcript}\n\nAgent's next reply:",
                                             max_tokens=250, temperature=0.5)
    if not text:
        raise HTTPException(status_code=502, detail="The AI returned an empty suggestion. Try again.")
    return {"suggestion": text, "used_knowledge": bool(knowledge)}


async def rewrite(db: AsyncSession, workspace_id: uuid.UUID, text: str, style: str) -> str:
    system = (
        "You edit WhatsApp messages written by a support agent. "
        + STYLE_PROMPTS.get(style, STYLE_PROMPTS["professional"])
        + " Keep the original language. Return only the rewritten message."
    )
    out = await llm_service.assist_complete(db, workspace_id, system, text, max_tokens=500, temperature=0.3)
    return out or text


async def translate(db: AsyncSession, workspace_id: uuid.UUID, text: str, target_language: str) -> str:
    system = (
        f"Translate the user's text into {target_language}. Keep names, numbers, links and emojis unchanged. "
        "Return only the translation."
    )
    return await llm_service.assist_complete(db, workspace_id, system, text, max_tokens=800, temperature=0.1)


async def insights(db: AsyncSession, workspace_id: uuid.UUID, conversation_id: uuid.UUID) -> dict:
    transcript, _ = await _transcript(db, workspace_id, conversation_id, limit=60)
    system = (
        "Analyse this WhatsApp business conversation. Respond ONLY with JSON of this shape: "
        '{"summary": "2-3 sentences", "sentiment": "positive|neutral|negative", '
        '"intent": "short phrase, e.g. pricing enquiry, order status, complaint, booking", '
        '"lead_score": 0-100 (how likely to buy), "lead_stage": "new|contacted|qualified|converted|lost", '
        '"key_points": ["up to 4 short points"], "next_action": "one concrete next step for the agent"}'
    )
    raw = await llm_service.assist_complete(db, workspace_id, system, transcript, max_tokens=450, temperature=0.2)
    cleaned = raw.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    try:
        data = json.loads(cleaned[cleaned.find("{"): cleaned.rfind("}") + 1])
    except (ValueError, json.JSONDecodeError):
        return {"summary": raw[:600], "sentiment": "neutral", "intent": "unknown", "lead_score": 0,
                "lead_stage": "new", "key_points": [], "next_action": ""}
    try:
        score = max(0, min(100, int(data.get("lead_score", 0))))
    except (TypeError, ValueError):
        score = 0
    sentiment = str(data.get("sentiment", "neutral")).lower()
    return {
        "summary": str(data.get("summary", ""))[:800],
        "sentiment": sentiment if sentiment in ("positive", "neutral", "negative") else "neutral",
        "intent": str(data.get("intent", ""))[:80],
        "lead_score": score,
        "lead_stage": str(data.get("lead_stage", "new"))[:20],
        "key_points": [str(p)[:200] for p in (data.get("key_points") or [])][:4],
        "next_action": str(data.get("next_action", ""))[:300],
    }


async def transcribe(db: AsyncSession, workspace_id: uuid.UUID, conversation_id: uuid.UUID,
                     message_id: uuid.UUID) -> str:
    """Speech-to-text for a voice note / audio message (OpenAI Whisper)."""
    from app.services import conversation_service

    msg = await db.get(Message, message_id)
    if msg is None or msg.conversation_id != conversation_id or msg.workspace_id != workspace_id:
        raise HTTPException(status_code=404, detail="Message not found.")
    if msg.message_type != "audio":
        raise HTTPException(status_code=422, detail="Only audio messages can be transcribed.")
    if (msg.payload or {}).get("transcript"):
        return msg.payload["transcript"]

    key = await _openai_key(db, workspace_id)
    data, mime = await conversation_service.fetch_media(db, workspace_id, conversation_id, message_id)
    ext = {"audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac",
           "audio/amr": "amr"}.get(mime.split(";")[0], "ogg")
    try:
        async with httpx.AsyncClient(timeout=90) as client:
            r = await client.post(
                "https://api.openai.com/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {key}"},
                data={"model": "whisper-1"},
                files={"file": (f"voice.{ext}", data, mime)},
            )
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Could not reach the transcription service.")
    if r.status_code != 200:
        logger.warning("transcribe_failed", status=r.status_code, body=r.text[:200])
        raise HTTPException(status_code=502, detail="Transcription failed. Check the OpenAI key in AI Hub.")
    text = (r.json().get("text") or "").strip()
    msg.payload = {**(msg.payload or {}), "transcript": text}
    await db.flush()
    return text


async def _openai_key(db: AsyncSession, workspace_id: uuid.UUID) -> str:
    from app.core.encryption import decrypt_value
    s = await llm_service._load_settings(db, workspace_id)
    if s is not None and s.provider == "openai" and s.mode != "platform" and s.api_key_encrypted:
        try:
            return decrypt_value(s.api_key_encrypted)
        except Exception:
            pass
    if settings.OPENAI_API_KEY:
        return settings.OPENAI_API_KEY
    raise HTTPException(
        status_code=400,
        detail="Voice transcription needs an OpenAI key (AI Hub with provider OpenAI, or the platform key).",
    )
