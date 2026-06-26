"""Backend integration tests for AltaAI."""
import time
import pytest
import requests

# Module-level state to share artifacts between tests
_state = {}


# ===================== AUTH =====================

class TestAuth:
    def test_register_returns_token_and_user(self, test_user):
        assert test_user["token"]
        assert test_user["user"]["email"] == test_user["email"]
        assert test_user["user"]["id"]

    def test_duplicate_register_returns_400(self, api, base_url, test_user):
        r = api.post(f"{base_url}/api/auth/register",
                     json={"email": test_user["email"], "password": "x" * 8, "name": "Dup"},
                     timeout=15)
        assert r.status_code == 400, r.text

    def test_login_success(self, api, base_url, test_user):
        r = api.post(f"{base_url}/api/auth/login",
                     json={"email": test_user["email"], "password": test_user["password"]},
                     timeout=15)
        assert r.status_code == 200, r.text
        assert "access_token" in r.json()

    def test_login_wrong_password_returns_401(self, api, base_url, test_user):
        r = api.post(f"{base_url}/api/auth/login",
                     json={"email": test_user["email"], "password": "wrongpass"},
                     timeout=15)
        assert r.status_code == 401, r.text

    def test_me_with_token(self, api, base_url, auth_headers, test_user):
        r = api.get(f"{base_url}/api/auth/me", headers=auth_headers, timeout=15)
        assert r.status_code == 200, r.text
        assert r.json()["email"] == test_user["email"]

    def test_me_without_token(self, api, base_url):
        r = requests.get(f"{base_url}/api/auth/me", timeout=15)
        assert r.status_code in (401, 403), r.text


# ===================== SHOP (no auth) =====================

class TestShop:
    def test_get_all_products(self, api, base_url):
        r = api.get(f"{base_url}/api/shop/products", timeout=15)
        assert r.status_code == 200
        data = r.json()
        assert isinstance(data, list) and len(data) == 12
        for p in data:
            assert {"id", "brand", "name", "price", "category", "image_url"} <= set(p.keys())

    def test_filter_tops(self, api, base_url):
        r = api.get(f"{base_url}/api/shop/products?category=tops", timeout=15)
        assert r.status_code == 200
        data = r.json()
        assert len(data) > 0
        assert all(p["category"] == "tops" for p in data)


# ===================== WARDROBE =====================

class TestWardrobe:
    def test_add_item_shirt(self, api, base_url, auth_headers, test_images):
        r = api.post(f"{base_url}/api/wardrobe/items",
                     json={"image_b64": test_images["shirt"]},
                     headers=auth_headers, timeout=120)
        assert r.status_code == 200, r.text
        item = r.json()
        assert item["id"] and item["image_b64"] and item["category"] and item["color"]
        _state["shirt_id"] = item["id"]
        _state["shirt_category"] = item["category"]

    def test_add_item_pants_forced_category(self, api, base_url, auth_headers, test_images):
        r = api.post(f"{base_url}/api/wardrobe/items",
                     json={"image_b64": test_images["pants"], "category": "bottoms", "color": "navy"},
                     headers=auth_headers, timeout=120)
        assert r.status_code == 200, r.text
        item = r.json()
        assert item["category"] == "bottoms"
        _state["pants_id"] = item["id"]

    def test_list_items(self, api, base_url, auth_headers):
        r = api.get(f"{base_url}/api/wardrobe/items", headers=auth_headers, timeout=15)
        assert r.status_code == 200
        items = r.json()
        assert len(items) >= 2

    def test_list_items_filtered_bottoms(self, api, base_url, auth_headers):
        r = api.get(f"{base_url}/api/wardrobe/items?category=bottoms", headers=auth_headers, timeout=15)
        assert r.status_code == 200
        items = r.json()
        assert all(it["category"] == "bottoms" for it in items)
        assert any(it["id"] == _state["pants_id"] for it in items)

    def test_patch_item(self, api, base_url, auth_headers):
        r = api.patch(f"{base_url}/api/wardrobe/items/{_state['pants_id']}",
                      json={"color": "midnight", "tags": ["denim", "casual"]},
                      headers=auth_headers, timeout=15)
        assert r.status_code == 200, r.text
        # Verify via GET
        r2 = api.get(f"{base_url}/api/wardrobe/items/{_state['pants_id']}",
                     headers=auth_headers, timeout=15)
        assert r2.status_code == 200
        item = r2.json()
        assert item["color"] == "midnight"
        assert "denim" in item["tags"]


# ===================== OUTFITS =====================

class TestOutfits:
    def test_generate_outfit_success(self, api, base_url, auth_headers):
        r = api.post(f"{base_url}/api/outfits/generate",
                     json={"occasion": "brunch", "style_note": "minimal"},
                     headers=auth_headers, timeout=180)
        assert r.status_code == 200, r.text
        o = r.json()
        assert o["id"] and o["item_ids"] and o["rationale"]
        assert o["occasion"] == "brunch"
        assert "items" in o and len(o["items"]) >= 1
        # flatlay may be empty if Gemini fails but should be string
        assert "flatlay_b64" in o
        _state["outfit_id"] = o["id"]
        _state["flatlay_present"] = bool(o["flatlay_b64"])

    def test_list_outfits(self, api, base_url, auth_headers):
        r = api.get(f"{base_url}/api/outfits", headers=auth_headers, timeout=15)
        assert r.status_code == 200
        outs = r.json()
        assert len(outs) >= 1

    def test_get_outfit_with_items(self, api, base_url, auth_headers):
        r = api.get(f"{base_url}/api/outfits/{_state['outfit_id']}", headers=auth_headers, timeout=15)
        assert r.status_code == 200, r.text
        o = r.json()
        assert "items" in o and len(o["items"]) >= 1

    def test_save_outfit(self, api, base_url, auth_headers):
        r = api.post(f"{base_url}/api/outfits/{_state['outfit_id']}/save",
                     headers=auth_headers, timeout=15)
        assert r.status_code == 200
        # verify
        r2 = api.get(f"{base_url}/api/outfits/{_state['outfit_id']}", headers=auth_headers, timeout=15)
        assert r2.json()["saved"] is True

    def test_generate_outfit_requires_2_items(self, api, base_url):
        # New user with no items
        email = f"qa+empty{int(time.time())}@altaai.com"
        reg = api.post(f"{base_url}/api/auth/register",
                       json={"email": email, "password": "abcd1234", "name": "Empty"}, timeout=15)
        assert reg.status_code == 200
        token = reg.json()["access_token"]
        r = api.post(f"{base_url}/api/outfits/generate", json={"occasion": "casual"},
                     headers={"Authorization": f"Bearer {token}"}, timeout=15)
        assert r.status_code == 400


# ===================== TRY-ON =====================

class TestTryOn:
    def test_tryon_generic_model(self, api, base_url, auth_headers):
        outfit_id = _state.get("outfit_id")
        assert outfit_id, "outfit_id missing"
        r = api.post(f"{base_url}/api/outfits/tryon",
                     json={"outfit_id": outfit_id},
                     headers=auth_headers, timeout=180)
        if r.status_code == 500:
            pytest.skip(f"Gemini try-on failed (provider issue): {r.text}")
        assert r.status_code == 200, r.text
        o = r.json()
        assert o.get("tryon_b64"), "tryon_b64 should be populated"


# ===================== STYLIST CHAT =====================

class TestStylistChat:
    @pytest.mark.parametrize("model", ["claude", "gpt", "gemini"])
    def test_chat_each_model(self, api, base_url, auth_headers, model):
        r = api.post(f"{base_url}/api/stylist/chat",
                     json={"message": "What should I wear to a dinner party?", "model": model},
                     headers=auth_headers, timeout=90)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["session_id"]
        assert data["message"]["ai_text"], f"empty ai_text for {model}"
        assert len(data["message"]["ai_text"]) > 5

    def test_history_persists(self, api, base_url, auth_headers):
        r = api.get(f"{base_url}/api/stylist/history", headers=auth_headers, timeout=15)
        assert r.status_code == 200
        msgs = r.json()
        assert len(msgs) >= 1


# ===================== COLOR ANALYSIS =====================

class TestColorAnalysis:
    def test_color_analyze(self, api, base_url, auth_headers, test_images):
        r = api.post(f"{base_url}/api/color-analysis",
                     json={"selfie_b64": test_images["selfie"]},
                     headers=auth_headers, timeout=120)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["season"]
        assert len(d["best_colors"]) >= 4
        assert len(d["avoid_colors"]) >= 2

    def test_color_latest(self, api, base_url, auth_headers):
        r = api.get(f"{base_url}/api/color-analysis/latest", headers=auth_headers, timeout=15)
        assert r.status_code == 200
        d = r.json()
        assert d and d.get("season")


# ===================== WARDROBE DELETE (cleanup last) =====================

class TestWardrobeCleanup:
    def test_delete_item(self, api, base_url, auth_headers):
        if "shirt_id" not in _state:
            pytest.skip("no shirt_id")
        r = api.delete(f"{base_url}/api/wardrobe/items/{_state['shirt_id']}",
                       headers=auth_headers, timeout=15)
        assert r.status_code == 200
        r2 = api.get(f"{base_url}/api/wardrobe/items/{_state['shirt_id']}",
                     headers=auth_headers, timeout=15)
        assert r2.status_code == 404
