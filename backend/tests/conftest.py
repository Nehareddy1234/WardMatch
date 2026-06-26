import os
import time
import pytest
import requests

BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") if os.environ.get("EXPO_PUBLIC_BACKEND_URL") else None
if not BASE_URL:
    # Fallback to frontend .env
    from pathlib import Path
    env = Path("/app/frontend/.env").read_text()
    for line in env.splitlines():
        if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
            break


@pytest.fixture(scope="session")
def base_url():
    return BASE_URL


@pytest.fixture(scope="session")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="session")
def test_user(api):
    """Create + login a brand-new user; return (token, user, email)."""
    email = f"qa+{int(time.time())}@altaai.com"
    password = "testpass1234"
    name = "QA Tester"
    r = api.post(f"{BASE_URL}/api/auth/register",
                 json={"email": email, "password": password, "name": name}, timeout=30)
    assert r.status_code == 200, f"register failed: {r.status_code} {r.text}"
    data = r.json()
    return {
        "token": data["access_token"],
        "user": data["user"],
        "email": email,
        "password": password,
    }


@pytest.fixture(scope="session")
def auth_headers(test_user):
    return {"Authorization": f"Bearer {test_user['token']}", "Content-Type": "application/json"}


@pytest.fixture(scope="session")
def test_images():
    return {
        "shirt": open("/tmp/test_shirt.b64").read(),
        "pants": open("/tmp/test_pants.b64").read(),
        "selfie": open("/tmp/test_selfie.b64").read(),
    }
