"""Offline regression checks: no server, credentials or network required."""
import asyncio
import pytest
import server
from fastapi import HTTPException


def piece(id, category, needs_bottom=False):
    return dict(id=id, category=category, needs_bottom=needs_bottom, color="navy", tags=[], image_b64="image")


def test_outfit_completeness():
    assert not server.valid_outfit([piece("b", "bottoms"), piece("s", "shoes")])
    assert not server.valid_outfit([piece("t", "tops"), piece("s", "shoes")])
    assert server.valid_outfit([piece("t", "tops"), piece("b", "bottoms")])
    assert server.valid_outfit([piece("d", "dresses")])
    assert server.valid_outfit([piece("d", "dresses"), piece("b", "bottoms")])
    assert not server.valid_outfit([piece("d", "dresses", True)])


def test_bad_key_is_not_saved_as_fake_top(monkeypatch):
    monkeypatch.setattr(server, "_shrink_b64", lambda b, **kw: b)
    monkeypatch.setattr(server, "_local_remove_bg", lambda b, **kw: b)
    async def fail(**kw):
        raise HTTPException(401, "bad key")
    monkeypatch.setattr(server, "_llm_text", fail)
    with pytest.raises(HTTPException) as error:
        asyncio.run(server.process_item(server.ProcessItemIn(image_b64="image", api_key="bad")))
    assert error.value.status_code == 401


def test_invalid_color_analysis_is_not_fabricated(monkeypatch):
    monkeypatch.setattr(server, "_shrink_b64", lambda *a: "image")
    async def reply(**kw):
        return "Sorry, I cannot see a face"
    monkeypatch.setattr(server, "_llm_text", reply)
    with pytest.raises(HTTPException) as error:
        asyncio.run(server.color_analysis(server.ColorAnalysisIn(selfie_b64="image", api_key="test")))
    assert error.value.status_code == 502


def test_ai_selection_runs_without_trend_mode_and_keeps_six_images(monkeypatch):
    items = [piece("t", "tops"), piece("b", "bottoms"), piece("s", "shoes"), piece("j", "outerwear"), piece("a", "accessories"), piece("a2", "accessories")]
    calls = []
    async def pick(key, supplied, brief, occasion, note):
        calls.append(occasion)
        return supplied
    async def text(**kw): return "An office look."
    async def image(**kw):
        assert len(kw["ref_b64s"]) == 6
        return "render"
    monkeypatch.setattr(server, "_llm_pick_items", pick)
    monkeypatch.setattr(server, "_llm_text", text)
    monkeypatch.setattr(server, "_emergent_image_edit", image)
    monkeypatch.setattr(server, "_shrink_b64", lambda *a: "image")
    result = asyncio.run(server.generate_outfit(server.GenerateOutfitIn(items=items, occasion="office", api_key="test")))
    assert calls == ["office"]
    assert len(result["item_ids"]) == 6
