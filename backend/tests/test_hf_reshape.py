import base64
import io
import sys
import types

import pytest
from PIL import Image

import hf_reshape as hr
from garment_prompts import look_prompt, refine_prompt


def png_b64():
    buf = io.BytesIO(); Image.new("RGB", (8, 8), "pink").save(buf, "PNG")
    return base64.b64encode(buf.getvalue()).decode()


def fake_gradio(monkeypatch, predict):
    mod = types.ModuleType("gradio_client")
    class Client:
        def __init__(self, space, token=None, verbose=False): self.space = space
        def predict(self, *a, **k): return predict(*a, **k)
    mod.Client = Client
    mod.handle_file = lambda p: p
    monkeypatch.setitem(sys.modules, "gradio_client", mod)


def test_returns_png_and_uses_short_look_prompt(monkeypatch, tmp_path):
    seen = {}
    def predict(*, prompt, api_name, **rest):
        seen["prompt"] = prompt
        out = tmp_path / "r.webp"; Image.new("RGB", (16, 16), "white").save(out, "WEBP")
        return (str(out), 1)
    fake_gradio(monkeypatch, predict)
    b64, mime = hr.reshape_sync(png_b64(), look_prompt("flat", "tops"))
    assert mime == "image/png" and base64.b64decode(b64).startswith(b"\x89PNG")
    assert "full length" in seen["prompt"] and len(seen["prompt"]) < 650


def test_quota_error_is_explained(monkeypatch):
    monkeypatch.delenv("HF_TOKEN", raising=False)
    def predict(*a, **k): raise RuntimeError("You have exceeded your GPU quota (60s requested vs. 0s left). Try again in 5:32:10")
    fake_gradio(monkeypatch, predict)
    with pytest.raises(hr.HFReshapeError) as e:
        hr.reshape_sync(png_b64(), "ghost")
    assert e.value.status == 429 and "HF_TOKEN" in str(e.value) and "5 h 32 min" in str(e.value)


def test_skirt_prompt_names_the_skirt_and_never_poses_sleeves():
    for look in ("flat", "held", "ghost"):
        prompt = look_prompt(look, "bottoms", ["skirt"])
        assert "Iron this skirt" in prompt and "Do not add sleeves" in prompt
        assert prompt.count("sleeves") == 1 and "shoulders" not in prompt


def test_wrong_tag_cannot_rename_the_garment():
    assert "sweater" not in look_prompt("flat", "bottoms", ["sweater"])
    assert "t-shirt" in look_prompt("flat", "tops", ["t-shirt"])
    assert "Iron" not in look_prompt("flat", "shoes", ["boots"])


def test_refine_starts_with_the_typed_instruction():
    prompt = refine_prompt("Straighten the hem.", "bottoms", ["skirt"])
    assert prompt.startswith("Straighten the hem.") and "skirt" in prompt


def test_falls_back_to_the_second_space_but_not_when_the_limit_is_used(monkeypatch, tmp_path):
    monkeypatch.delenv("HF_RESHAPE_SPACE", raising=False)
    calls = []
    def predict(*a, api_name, **k):
        calls.append(api_name)
        if api_name == "/generate": raise RuntimeError(error)
        out = tmp_path / "r.png"; Image.new("RGB", (16, 16), "white").save(out)
        return (str(out), 1)
    fake_gradio(monkeypatch, predict)
    error = "Space is paused"
    assert hr.reshape_sync(png_b64(), "x")[1] == "image/png" and calls == ["/generate", "/generate", "/infer"]
    calls.clear(); error = "You have exceeded your ZeroGPU runs limit."
    with pytest.raises(hr.HFReshapeError) as e:
        hr.reshape_sync(png_b64(), "x")
    assert e.value.status == 429 and calls == ["/generate"]
