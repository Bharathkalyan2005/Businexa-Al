"""Security tests verifying internal API key enforcement across FastAPI routes."""

from fastapi.testclient import TestClient

from app.config import settings
from app.main import app


client = TestClient(app)


def test_health_is_public() -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"


def test_universal_requires_internal_key(monkeypatch) -> None:
    monkeypatch.setattr(settings, "internal_api_key", "test-secret-key")
    resp = client.post("/universal/generate")
    assert resp.status_code == 401


def test_universal_rejects_wrong_internal_key(monkeypatch) -> None:
    monkeypatch.setattr(settings, "internal_api_key", "test-secret-key")
    resp = client.post(
        "/universal/generate",
        headers={"X-Internal-Key": "wrong-key"},
    )
    assert resp.status_code == 401


def test_datasets_profile_requires_internal_key(monkeypatch) -> None:
    monkeypatch.setattr(settings, "internal_api_key", "test-secret-key")
    resp = client.post(
        "/datasets/00000000-0000-0000-0000-000000000000/profile",
        json={"blob_url": "https://example.com/a.csv", "business_type": "retail"},
    )
    assert resp.status_code == 401


def test_ai_chat_requires_internal_key(monkeypatch) -> None:
    monkeypatch.setattr(settings, "internal_api_key", "test-secret-key")
    resp = client.post(
        "/ai/chat",
        json={"business_id": "00000000-0000-0000-0000-000000000000", "question": "Hi"},
    )
    assert resp.status_code == 401


def test_reports_generate_requires_internal_key(monkeypatch) -> None:
    monkeypatch.setattr(settings, "internal_api_key", "test-secret-key")
    resp = client.post(
        "/reports/generate",
        json={
            "business_id": "00000000-0000-0000-0000-000000000000",
            "dataset_id": "00000000-0000-0000-0000-000000000000",
        },
    )
    assert resp.status_code == 401


def test_fail_closed_when_internal_key_empty(monkeypatch) -> None:
    monkeypatch.setattr(settings, "internal_api_key", "")
    resp = client.post(
        "/universal/generate",
        headers={"X-Internal-Key": "anything"},
    )
    assert resp.status_code == 503
