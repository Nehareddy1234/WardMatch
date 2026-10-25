import os
import pytest


def test_health(base_url, api):
    r = api.get(f"{base_url}/api/", timeout=10)
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_shop_products(base_url, api):
    r = api.get(f"{base_url}/api/shop/products", timeout=10)
    assert r.status_code == 200
    products = r.json()
    assert len(products) == 12
    for p in products:
        assert all(k in p for k in ("id", "brand", "name", "price", "category", "image_url"))


def test_shop_filter(base_url, api):
    r = api.get(f"{base_url}/api/shop/products?category=tops", timeout=10)
    assert r.status_code == 200
    assert all(p["category"] == "tops" for p in r.json())


def test_process_item_requires_key(base_url, api, test_image):
    r = api.post(f"{base_url}/api/ai/process-item", json={"image_b64": test_image}, timeout=10)
    assert r.status_code == 422


def test_generate_requires_key(base_url, api):
    r = api.post(f"{base_url}/api/ai/generate-outfit", json={"items": []}, timeout=10)
    assert r.status_code == 422


def test_chat_requires_key(base_url, api):
    r = api.post(f"{base_url}/api/ai/chat", json={"message": "hi"}, timeout=10)
    assert r.status_code == 422


def test_color_requires_key(base_url, api):
    r = api.post(f"{base_url}/api/ai/color-analysis", json={"selfie_b64": "abc"}, timeout=10)
    assert r.status_code == 422


def test_test_key_no_key(base_url, api):
    r = api.post(f"{base_url}/api/ai/test-key", json={}, timeout=10)
    assert r.status_code == 422


@pytest.mark.skipif(not os.getenv("WARDMATCH_TEST_LLM_KEY"), reason="WARDMATCH_TEST_LLM_KEY not set")
def test_process_item(base_url, api, test_image, llm_key):
    r = api.post(f"{base_url}/api/ai/process-item",
                 json={"image_b64": test_image, "api_key": llm_key}, timeout=120)
    assert r.status_code == 200
    data = r.json()
    assert "image_b64" in data
    assert data["category"] in ("tops", "bottoms", "dresses", "outerwear", "shoes", "accessories", "neutral")
    assert isinstance(data["tags"], list)


@pytest.mark.skipif(not os.getenv("WARDMATCH_TEST_LLM_KEY"), reason="WARDMATCH_TEST_LLM_KEY not set")
def test_generate_outfit(base_url, api, test_image, llm_key):
    items = [{"id": str(i), "category": c, "color": "beige", "tags": ["casual"],
              "needs_bottom": c == "tops", "image_b64": test_image}
             for i, c in enumerate(["tops", "bottoms", "shoes"])]
    r = api.post(f"{base_url}/api/ai/generate-outfit",
                 json={"items": items, "api_key": llm_key}, timeout=120)
    assert r.status_code == 200
    data = r.json()
    assert "item_ids" in data
    assert isinstance(data["rationale"], str)
    assert "flatlay_b64" in data


@pytest.mark.skipif(not os.getenv("WARDMATCH_TEST_LLM_KEY"), reason="WARDMATCH_TEST_LLM_KEY not set")
def test_chat(base_url, api, llm_key):
    r = api.post(f"{base_url}/api/ai/chat",
                 json={"message": "What color suits me for summer?", "api_key": llm_key}, timeout=60)
    assert r.status_code == 200
    assert "ai_text" in r.json()
    assert len(r.json()["ai_text"]) > 0


@pytest.mark.skipif(not os.getenv("WARDMATCH_TEST_LLM_KEY"), reason="WARDMATCH_TEST_LLM_KEY not set")
def test_color_analysis(base_url, api, test_image, llm_key):
    r = api.post(f"{base_url}/api/ai/color-analysis",
                 json={"selfie_b64": test_image, "api_key": llm_key}, timeout=60)
    assert r.status_code == 200
    data = r.json()
    assert data["season"] in ("Spring", "Summer", "Autumn", "Winter") or "warm" in data["season"].lower() or "cool" in data["season"].lower()
    assert len(data["best_colors"]) >= 4
    assert len(data["avoid_colors"]) >= 2


@pytest.mark.skipif(not os.getenv("WARDMATCH_TEST_LLM_KEY"), reason="WARDMATCH_TEST_LLM_KEY not set")
def test_test_key(base_url, api, llm_key):
    r = api.post(f"{base_url}/api/ai/test-key", json={"api_key": llm_key}, timeout=30)
    assert r.status_code == 200
    assert r.json()["ok"] is True
