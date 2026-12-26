"""Tests for unified Groq <-> Gemini automatic failover."""

from __future__ import annotations

import pytest

from app.config import settings
from app.services.ai import gemini, llm_client


@pytest.fixture(autouse=True)
def _reset_state(monkeypatch: pytest.MonkeyPatch) -> None:
    llm_client.reset_provider_cooldowns()
    monkeypatch.setattr(settings, "groq_api_key", "gsk_test_key")
    monkeypatch.setattr(settings, "gemini_api_key", "gem_test_key")


@pytest.mark.asyncio
async def test_groq_429_switches_to_gemini(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []

    async def fake_groq(*args, **kwargs):
        calls.append("groq")
        return None, 429

    async def fake_gemini(*args, **kwargs):
        calls.append("gemini")
        return "Hello from Gemini", 200

    monkeypatch.setattr(llm_client, "_call_groq_once", fake_groq)
    monkeypatch.setattr(llm_client, "_call_gemini_once", fake_gemini)

    result = await llm_client.generate_text("sys", "user")
    assert result == "Hello from Gemini"
    assert calls == ["groq", "gemini"]

    # Next call should go straight to Gemini first because Groq is in cooldown
    calls.clear()
    result2 = await llm_client.generate_text("sys", "user")
    assert result2 == "Hello from Gemini"
    assert calls == ["gemini"]


@pytest.mark.asyncio
async def test_gemini_429_switches_to_groq(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []

    async def fake_gemini(*args, **kwargs):
        calls.append("gemini")
        return None, 429

    async def fake_groq(*args, **kwargs):
        calls.append("groq")
        return "Hello from Groq", 200

    monkeypatch.setattr(llm_client, "_call_gemini_once", fake_gemini)
    monkeypatch.setattr(llm_client, "_call_groq_once", fake_groq)

    result = await llm_client.generate_text("sys", "user", prefer="gemini")
    assert result == "Hello from Groq"
    assert calls == ["gemini", "groq"]


@pytest.mark.asyncio
async def test_empty_response_and_bad_json_failover(monkeypatch: pytest.MonkeyPatch) -> None:
    groq_calls = 0

    async def fake_groq(*args, **kwargs):
        nonlocal groq_calls
        groq_calls += 1
        if groq_calls == 1:
            return None, 200  # empty text
        return "not json", 200

    async def fake_gemini(*args, **kwargs):
        return '{"ok": true, "source": "gemini"}', 200

    monkeypatch.setattr(llm_client, "_call_groq_once", fake_groq)
    monkeypatch.setattr(llm_client, "_call_gemini_once", fake_gemini)

    data = await llm_client.generate_json("sys", "user")
    assert data == {"ok": True, "source": "gemini"}


@pytest.mark.asyncio
async def test_all_providers_fail_returns_friendly_message(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fail_provider(*args, **kwargs):
        return None, 503

    monkeypatch.setattr(llm_client, "_call_groq_once", fail_provider)
    monkeypatch.setattr(llm_client, "_call_gemini_once", fail_provider)

    text = await gemini.call_llm("sys", "user")
    assert "GEMINI_API_KEY" not in text
    assert "temporarily unavailable" in text.lower()
