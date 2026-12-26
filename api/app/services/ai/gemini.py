"""AI Service wrapper — routes requests through unified Groq <-> Gemini failover."""

from __future__ import annotations

import logging

from app.services.ai.llm_client import LLMUnavailableError, generate_text

logger = logging.getLogger(__name__)


async def call_llm(
    system_prompt: str,
    user_content: str,
    *,
    max_tokens: int = 1600,
) -> str:
    """Call the configured AI providers (Groq primary, Gemini failover)."""
    try:
        return await generate_text(
            system_prompt,
            user_content,
            max_tokens=max_tokens,
            temperature=0.3,
        )
    except LLMUnavailableError as exc:
        logger.warning("All AI providers unavailable: %s", exc)
        return (
            "The AI assistant is temporarily unavailable right now. "
            "Your dashboard metrics above are unaffected — please retry in a moment."
        )
