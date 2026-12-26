"""AI chat router — dataset-scoped Q&A with streaming and Groq <-> Gemini failover."""

from __future__ import annotations

import json
import logging
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.config import settings
from app.db.connection import DatabasePool
from app.dependencies import get_db_pool
from app.services.ai.ask_data import generate_chat_answer, stream_chat_answer
from app.services.ai.llm_client import LLMUnavailableError

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ai", tags=["ai"])
limiter = Limiter(key_func=get_remote_address)

_CHAT_HISTORY_LIMIT = 10


class ChatRequest(BaseModel):
    business_id: UUID
    dataset_id: UUID | None = None
    question: str


class ChatResponse(BaseModel):
    answer: str
    business_id: str
    dataset_id: str | None = None


async def _load_chat_context(
    db: DatabasePool,
    business_id: UUID,
    requested_dataset_id: UUID | None,
):
    business_row = await db.fetch_one(
        "SELECT id, name, business_type FROM businesses WHERE id = $1",
        business_id,
    )
    if not business_row:
        raise HTTPException(status_code=404, detail="Business not found.")

    if requested_dataset_id:
        dataset_row = await db.fetch_one(
            "SELECT id, storage_url, filename FROM datasets WHERE id = $1 AND business_id = $2",
            requested_dataset_id,
            business_id,
        )
        if not dataset_row:
            raise HTTPException(status_code=404, detail="Dataset not found for this workspace.")
    else:
        dataset_row = await db.fetch_one(
            "SELECT id, storage_url, filename FROM datasets WHERE business_id = $1 ORDER BY uploaded_at DESC LIMIT 1",
            business_id,
        )

    metrics_json: dict = {}
    dataset_id = None
    df = None
    if dataset_row:
        dataset_id = dataset_row["id"]
        snapshot_row = await db.fetch_one(
            "SELECT raw_json FROM metrics_snapshots WHERE dataset_id = $1 ORDER BY computed_at DESC LIMIT 1",
            dataset_id,
        )
        if snapshot_row and snapshot_row["raw_json"]:
            raw_val = snapshot_row["raw_json"]
            metrics_json = json.loads(raw_val) if isinstance(raw_val, str) else raw_val

        storage_url = dataset_row.get("storage_url")
        if storage_url:
            try:
                from app.services.blob import download_and_parse
                df = await download_and_parse(str(storage_url))
            except Exception as dl_exc:
                logger.warning("Could not download dataset for chat calculations: %s", dl_exc)

    # Fetch history strictly for THIS dataset_id
    if dataset_id:
        history_rows = await db.fetch_all(
            "SELECT role, content FROM chat_messages "
            "WHERE business_id = $1 AND dataset_id = $2 "
            "ORDER BY created_at DESC LIMIT $3",
            business_id,
            dataset_id,
            _CHAT_HISTORY_LIMIT,
        )
    else:
        history_rows = await db.fetch_all(
            "SELECT role, content FROM chat_messages "
            "WHERE business_id = $1 AND dataset_id IS NULL "
            "ORDER BY created_at DESC LIMIT $2",
            business_id,
            _CHAT_HISTORY_LIMIT,
        )

    recent_history = list(reversed([dict(r) for r in history_rows]))
    return business_row, dataset_id, metrics_json, df, recent_history


async def _persist_message(
    db: DatabasePool,
    business_id: UUID,
    dataset_id: UUID | None,
    role: str,
    content: str,
) -> None:
    if dataset_id:
        await db.execute(
            "INSERT INTO chat_messages (business_id, dataset_id, role, content) VALUES ($1, $2, $3, $4)",
            business_id,
            dataset_id,
            role,
            content,
        )
    else:
        await db.execute(
            "INSERT INTO chat_messages (business_id, role, content) VALUES ($1, $2, $3)",
            business_id,
            role,
            content,
        )


@router.post("/chat", response_model=ChatResponse)
@limiter.limit(f"{settings.rate_limit_chat}/minute")
async def chat_with_data(
    request: Request,
    body: ChatRequest,
    db: DatabasePool = Depends(get_db_pool),
) -> ChatResponse:
    """Non-streaming dataset-scoped chat endpoint."""
    business_row, dataset_id, metrics_json, df, recent_history = await _load_chat_context(
        db, body.business_id, body.dataset_id
    )

    await _persist_message(db, body.business_id, dataset_id, "user", body.question)

    answer = await generate_chat_answer(
        business_name=business_row["name"],
        business_type=business_row["business_type"],
        question=body.question,
        metrics=metrics_json,
        df=df,
        history=recent_history,
    )

    await _persist_message(db, body.business_id, dataset_id, "assistant", answer)

    return ChatResponse(
        answer=answer,
        business_id=str(body.business_id),
        dataset_id=str(dataset_id) if dataset_id else None,
    )


@router.post("/chat/stream")
@limiter.limit(f"{settings.rate_limit_chat}/minute")
async def stream_chat_with_data(
    request: Request,
    body: ChatRequest,
    db: DatabasePool = Depends(get_db_pool),
):
    """Stream dataset-scoped chat answers chunk-by-chunk (SSE text stream)."""
    business_row, dataset_id, metrics_json, df, recent_history = await _load_chat_context(
        db, body.business_id, body.dataset_id
    )

    async def event_stream():
        full_chunks: list[str] = []
        try:
            async for chunk in stream_chat_answer(
                business_name=business_row["name"],
                business_type=business_row["business_type"],
                question=body.question,
                metrics=metrics_json,
                df=df,
                history=recent_history,
            ):
                full_chunks.append(chunk)
                yield chunk

            full_answer = "".join(full_chunks).strip()
            if full_answer:
                await _persist_message(db, body.business_id, dataset_id, "user", body.question)
                await _persist_message(db, body.business_id, dataset_id, "assistant", full_answer)
        except LLMUnavailableError:
            yield "\n[ERROR]The AI assistant is temporarily busy. Please try again in a moment."
        except Exception as exc:
            logger.exception("Streaming chat error: %s", exc)
            yield "\n[ERROR]Could not complete the answer right now. Please retry."

    return StreamingResponse(
        event_stream(),
        media_type="text/plain; charset=utf-8",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
        },
    )
