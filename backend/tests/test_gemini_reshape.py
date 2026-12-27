import asyncio
import base64

import httpx
import pytest

import gemini_reshape as gr

PNG = base64.b64encode(b"\x89PNG\r\n\x1a\nfake").decode()


def run(coro):
    return asyncio.run(coro)


def fake_client(monkeypatch, status, payload, seen):
    class Client:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def post(self, url, headers=None, json=None):
            seen.update(url=url, headers=headers, json=json)
            return httpx.Response(status, json=payload)
    monkeypatch.setattr(gr.httpx, "AsyncClient", Client)


def test_missing_key_is_reported(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    with pytest.raises(gr.ReshapeError) as e:
        run(gr.reshape(PNG, "flat"))
    assert e.value.status == 503


def test_returns_generated_image_and_keeps_key_out_of_url(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "secret-key")
    seen = {}
    fake_client(monkeypatch, 200, {"candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "image/png", "data": "R0VO"}}]}}]}, seen)
    assert run(gr.reshape(PNG, "Iron this skirt.")) == ("R0VO", "image/png")
    assert "secret-key" not in seen["url"] and seen["headers"]["x-goog-api-key"] == "secret-key"
    parts = seen["json"]["contents"][0]["parts"]
    assert parts[0]["inline_data"]["mime_type"] == "image/png" and parts[1]["text"] == "Iron this skirt."


def test_free_tier_quota_gives_billing_hint(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    fake_client(monkeypatch, 429, {"error": {"message": "quota"}}, {})
    with pytest.raises(gr.ReshapeError) as e:
        run(gr.reshape(PNG, "flat"))
    assert e.value.status == 429 and "billing" in str(e.value)
