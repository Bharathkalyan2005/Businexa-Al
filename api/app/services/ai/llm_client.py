"""Unified LLM Client with automatic Groq <-> Gemini failover.

When one provider hits a rate limit (429), quota exhaustion, timeout,
server error (5xx), or empty response, the client automatically switches
to the other provider and marks the exhausted provider in a short cooldown.
"""

from __future__ import annotations

import json
import logging
import re
import time
from typing import Any

import httpx

from app.config import settings

logger = logging.getLogger(__name__)

GROQ_MODELS = [
    "qwen/qwen3.8-27b",
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
]

GEMINI_MODELS = [
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash",
]

_COOLDOWN_SECONDS = 60.0
_provider_cooldown_until: dict[str, float] = {
    "groq": 0.0,
    "gemini": 0.0,
}


class LLMUnavailableError(RuntimeError):
    """Raised when all configured AI providers fail or are rate-limited."""


def reset_provider_cooldowns() -> None:
    """Clear provider cooldown state (primarily for tests)."""
    _provider_cooldown_until["groq"] = 0.0
    _provider_cooldown_until["gemini"] = 0.0


def _mark_cooldown(provider: str, seconds: float = _COOLDOWN_SECONDS) -> None:
    _provider_cooldown_until[provider] = time.monotonic() + seconds


def _in_cooldown(provider: str) -> bool:
    return time.monotonic() < _provider_cooldown_until.get(provider, 0.0)


def _strip_json_fences(raw: str) -> str:
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    return text.strip()


async def _call_groq_once(
    client: httpx.AsyncClient,
    api_key: str,
    model: str,
    system_prompt: str,
    user_content: str,
    *,
    max_tokens: int,
    temperature: float,
    json_mode: bool,
) -> tuple[str | None, int | None]:
    payload: dict[str, Any] = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_content},
        ],
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    if json_mode:
        payload["response_format"] = {"type": "json_object"}

    resp = await client.post(
        "https://api.groq.com/openai/v1/chat/completions",
        json=payload,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
    )
    if resp.status_code != 200:
        logger.warning(
            "Groq model '%s' returned status %s: %s",
            model,
            resp.status_code,
            resp.text[:200],
        )
        return None, resp.status_code

    data = resp.json()
    choices = data.get("choices") or []
    if not choices:
        return None, 200
    text = (choices[0].get("message", {}).get("content") or "").strip()
    return (text if text else None), 200


async def _call_gemini_once(
    client: httpx.AsyncClient,
    api_key: str,
    model: str,
    system_prompt: str,
    user_content: str,
    *,
    max_tokens: int,
    temperature: float,
    json_mode: bool,
) -> tuple[str | None, int | None]:
    gen_config: dict[str, Any] = {
        "temperature": temperature,
        "maxOutputTokens": max_tokens,
    }
    if json_mode:
        gen_config["responseMimeType"] = "application/json"

    payload: dict[str, Any] = {
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"parts": [{"text": user_content}]}],
        "generationConfig": gen_config,
    }

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    resp = await client.post(
        url,
        json=payload,
        headers={
            "x-goog-api-key": api_key,
            "Content-Type": "application/json",
        },
    )
    if resp.status_code != 200:
        logger.warning(
            "Gemini model '%s' returned status %s: %s",
            model,
            resp.status_code,
            resp.text[:200],
        )
        return None, resp.status_code

    data = resp.json()
    candidates = data.get("candidates") or []
    if not candidates:
        return None, 200
    parts = candidates[0].get("content", {}).get("parts") or []
    text = "".join(str(p.get("text", "")) for p in parts).strip()
    return (text if text else None), 200


def _provider_order(prefer: str = "groq") -> list[str]:
    """Order providers with active (non-cooldown) providers first."""
    candidates = ["groq", "gemini"] if prefer == "groq" else ["gemini", "groq"]
    available = [
        p
        for p in candidates
        if (p == "groq" and settings.groq_api_key)
        or (p == "gemini" and settings.gemini_api_key)
    ]
    # Put non-cooldown providers first, then cooldown providers as a last resort
    not_cooled = [p for p in available if not _in_cooldown(p)]
    cooled = [p for p in available if _in_cooldown(p)]
    return not_cooled + cooled


async def _run_with_failover(
    system_prompt: str,
    user_content: str,
    *,
    max_tokens: int,
    temperature: float,
    json_mode: bool,
    prefer: str = "groq",
) -> str:
    order = _provider_order(prefer=prefer)
    if not order:
        raise LLMUnavailableError("No AI providers are configured.")

    errors: list[str] = []

    async with httpx.AsyncClient(timeout=35.0) as client:
        for provider in order:
            if provider == "groq":
                api_key = settings.groq_api_key
                models = GROQ_MODELS
                caller = _call_groq_once
            else:
                api_key = settings.gemini_api_key
                models = GEMINI_MODELS
                caller = _call_gemini_once

            provider_rate_limited = False
            for model in models:
                try:
                    text, status_code = await caller(
                        client,
                        api_key,
                        model,
                        system_prompt,
                        user_content,
                        max_tokens=max_tokens,
                        temperature=temperature,
                        json_mode=json_mode,
                    )
                except Exception as exc:
                    errors.append(f"{provider}/{model}: {type(exc).__name__}")
                    logger.warning("%s/%s call failed: %s", provider, model, exc)
                    continue

                if status_code == 429:
                    provider_rate_limited = True
                    errors.append(f"{provider}/{model}: 429")
                    logger.warning(
                        "%s hit rate limit (429); switching to backup provider.",
                        provider,
                    )
                    break

                if status_code in (401, 403):
                    provider_rate_limited = True
                    errors.append(f"{provider}/{model}: {status_code}")
                    break

                if not text:
                    errors.append(f"{provider}/{model}: empty/status={status_code}")
                    continue

                if json_mode:
                    try:
                        json.loads(_strip_json_fences(text))
                    except json.JSONDecodeError as exc:
                        errors.append(f"{provider}/{model}: invalid JSON ({exc})")
                        continue

                return text

            if provider_rate_limited:
                _mark_cooldown(provider)

    raise LLMUnavailableError(
        "All AI providers failed or are temporarily rate-limited: "
        + "; ".join(errors)
    )


async def generate_text(
    system_prompt: str,
    user_content: str,
    *,
    max_tokens: int = 1600,
    temperature: float = 0.3,
    prefer: str = "groq",
) -> str:
    """Generate plain text with automatic Groq <-> Gemini failover."""
    return await _run_with_failover(
        system_prompt,
        user_content,
        max_tokens=max_tokens,
        temperature=temperature,
        json_mode=False,
        prefer=prefer,
    )


async def generate_json(
    system_prompt: str,
    user_content: str,
    *,
    max_tokens: int = 2048,
    temperature: float = 0.2,
    prefer: str = "groq",
) -> dict[str, Any]:
    """Generate and parse a JSON object with automatic Groq <-> Gemini failover."""
    raw = await _run_with_failover(
        system_prompt,
        user_content,
        max_tokens=max_tokens,
        temperature=temperature,
        json_mode=True,
        prefer=prefer,
    )
    return json.loads(_strip_json_fences(raw))


async def stream_text(
    system_prompt: str,
    user_content: str,
    *,
    max_tokens: int = 2048,
    temperature: float = 0.3,
    prefer: str = "groq",
):
    """Async generator yielding text chunks with automatic Groq <-> Gemini failover."""
    order = _provider_order(prefer=prefer)
    if not order:
        raise LLMUnavailableError("No AI providers are configured.")

    errors: list[str] = []

    async with httpx.AsyncClient(timeout=60.0) as client:
        for provider in order:
            if provider == "groq":
                api_key = settings.groq_api_key
                models = GROQ_MODELS
            else:
                api_key = settings.gemini_api_key
                models = GEMINI_MODELS

            provider_rate_limited = False
            for model in models:
                emitted_any = False
                try:
                    if provider == "groq":
                        payload = {
                            "model": model,
                            "messages": [
                                {"role": "system", "content": system_prompt},
                                {"role": "user", "content": user_content},
                            ],
                            "temperature": temperature,
                            "max_tokens": max_tokens,
                            "stream": True,
                        }
                        async with client.stream(
                            "POST",
                            "https://api.groq.com/openai/v1/chat/completions",
                            json=payload,
                            headers={
                                "Authorization": f"Bearer {api_key}",
                                "Content-Type": "application/json",
                            },
                        ) as resp:
                            if resp.status_code == 429 or resp.status_code in (401, 403):
                                provider_rate_limited = True
                                errors.append(f"groq/{model}: {resp.status_code}")
                                break
                            if resp.status_code != 200:
                                errors.append(f"groq/{model}: {resp.status_code}")
                                continue
                            async for line in resp.aiter_lines():
                                if not line or not line.startswith("data:"):
                                    continue
                                data_str = line[5:].strip()
                                if data_str == "[DONE]":
                                    break
                                try:
                                    chunk = json.loads(data_str)
                                    delta = (
                                        chunk.get("choices", [{}])[0]
                                        .get("delta", {})
                                        .get("content")
                                    )
                                    if delta:
                                        emitted_any = True
                                        yield delta
                                except json.JSONDecodeError:
                                    continue
                    else:
                        url = (
                            f"https://generativelanguage.googleapis.com/v1beta/models/"
                            f"{model}:streamGenerateContent?alt=sse"
                        )
                        payload = {
                            "system_instruction": {"parts": [{"text": system_prompt}]},
                            "contents": [{"parts": [{"text": user_content}]}],
                            "generationConfig": {
                                "temperature": temperature,
                                "maxOutputTokens": max_tokens,
                            },
                        }
                        async with client.stream(
                            "POST",
                            url,
                            json=payload,
                            headers={
                                "x-goog-api-key": api_key,
                                "Content-Type": "application/json",
                            },
                        ) as resp:
                            if resp.status_code == 429 or resp.status_code in (401, 403):
                                provider_rate_limited = True
                                errors.append(f"gemini/{model}: {resp.status_code}")
                                break
                            if resp.status_code != 200:
                                errors.append(f"gemini/{model}: {resp.status_code}")
                                continue
                            async for line in resp.aiter_lines():
                                if not line or not line.startswith("data:"):
                                    continue
                                data_str = line[5:].strip()
                                try:
                                    chunk = json.loads(data_str)
                                    parts = (
                                        chunk.get("candidates", [{}])[0]
                                        .get("content", {})
                                        .get("parts", [])
                                    )
                                    for part in parts:
                                        txt = part.get("text")
                                        if txt:
                                            emitted_any = True
                                            yield txt
                                except json.JSONDecodeError:
                                    continue
                except Exception as exc:
                    errors.append(f"{provider}/{model}: {type(exc).__name__}")
                    logger.warning("Streaming %s/%s failed: %s", provider, model, exc)
                    if emitted_any:
                        return
                    continue

                if emitted_any:
                    return
                errors.append(f"{provider}/{model}: empty stream")

            if provider_rate_limited:
                _mark_cooldown(provider)

    raise LLMUnavailableError(
        "All AI providers failed or are temporarily rate-limited: "
        + "; ".join(errors)
    )

