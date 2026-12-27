"""Paid, opt-in garment reshaping (ironed flat lay / held up / ghost mannequin) via the Gemini API.

The key is read from backend/.env (GEMINI_API_KEY) and never sent to the app.
Each call generates one image and is billed to the key's Google Cloud project.
"""
from __future__ import annotations

import base64
import os

import httpx

DEFAULT_MODEL = "gemini-3.1-flash-image"
API = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

class ReshapeError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def configured() -> bool:
    return bool(os.environ.get("GEMINI_API_KEY", "").strip())


def _mime(b64: str) -> str:
    return "image/png" if b64.startswith("iVBOR") else "image/jpeg"


async def reshape(image_b64: str, prompt: str) -> tuple[str, str]:
    """Return (image_b64, mime) of the generated photo."""
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        raise ReshapeError(503, "Gemini is not set up. Add GEMINI_API_KEY to backend/.env and restart the backend.")
    base64.b64decode(image_b64, validate=True)
    model = os.environ.get("GEMINI_IMAGE_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL
    body = {
        "contents": [{"role": "user", "parts": [
            {"inline_data": {"mime_type": _mime(image_b64), "data": image_b64}},
            {"text": prompt},
        ]}],
        "generationConfig": {"responseModalities": ["IMAGE"]},
    }
    try:
        async with httpx.AsyncClient(timeout=180) as client:
            r = await client.post(API.format(model=model), headers={"x-goog-api-key": key}, json=body)
    except httpx.HTTPError as exc:
        raise ReshapeError(502, f"Could not reach Gemini ({type(exc).__name__}). Check your internet connection.")
    if r.status_code != 200:
        try:
            detail = r.json().get("error", {}).get("message", "")
        except ValueError:
            detail = r.text[:200]
        if r.status_code == 429:
            raise ReshapeError(429, "Gemini quota reached. Check that billing is enabled for this key's project. " + detail[:200])
        if r.status_code in (401, 403):
            raise ReshapeError(401, "Gemini rejected the key. Check GEMINI_API_KEY in backend/.env. " + detail[:200])
        raise ReshapeError(502, f"Gemini error {r.status_code}: {detail[:300]}")
    data = r.json()
    for cand in data.get("candidates") or []:
        for part in (cand.get("content") or {}).get("parts") or []:
            blob = part.get("inline_data") or part.get("inlineData") or {}
            if blob.get("data"):
                return blob["data"], blob.get("mime_type") or blob.get("mimeType") or "image/png"
    reason = ((data.get("candidates") or [{}])[0].get("finishReason")
              or (data.get("promptFeedback") or {}).get("blockReason") or "no image returned")
    raise ReshapeError(502, f"Gemini did not return an image ({reason}). Try again or pick another look.")
