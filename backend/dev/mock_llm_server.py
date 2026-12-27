"""Mock OpenAI-compatible LLM server for local development and testing.

Run with: python backend/dev/mock_llm_server.py
Then start the backend with: EMERGENT_PROXY_URL=http://127.0.0.1:8123 python backend/server.py

It implements just enough of /v1/chat/completions for WardMatch's flows
(item tagging, trend distillation, outfit picking, rationale, try-on
images, color analysis, chat) so the app can be exercised without a real
API key.
"""
import base64
import io
import json
import re

import uvicorn
from fastapi import FastAPI
from PIL import Image

app = FastAPI()

FLATLAY_B64 = None


def flatlay_png_b64() -> str:
    global FLATLAY_B64
    if FLATLAY_B64 is None:
        buf = io.BytesIO()
        Image.new("RGB", (640, 800), (244, 241, 234)).save(buf, "PNG")
        FLATLAY_B64 = base64.b64encode(buf.getvalue()).decode()
    return FLATLAY_B64


DISTILL = {
    "season": "Fall 2026",
    "headline": "Quiet luxury gets a rebellious edge this season.",
    "themes": [
        {"name": "Boho revival", "description": "Fringe, suede and flowy silhouettes return."},
        {"name": "Power minimalism", "description": "Sharp tailoring in monochrome palettes."},
    ],
    "colors": [
        {"name": "Oxblood", "hex": "#4A0E0E"},
        {"name": "Butter yellow", "hex": "#F5E6B8"},
        {"name": "Navy", "hex": "#1F2A44"},
    ],
    "silhouettes": ["barrel jeans", "oversized blazer", "midi skirt"],
    "styling_notes": ["Layer a structured blazer over flowy pieces.", "Anchor bright colors with navy basics."],
}


@app.post("/v1/chat/completions")
async def chat(body: dict):
    model = str(body.get("model", ""))
    messages = body.get("messages", [])
    user_text = ""
    for m in messages:
        if m.get("role") != "user":
            continue
        c = m.get("content")
        if isinstance(c, list):
            user_text += " ".join(p.get("text", "") for p in c if p.get("type") == "text")
        else:
            user_text += str(c or "")

    if model.startswith("gemini") and "image" in model:
        return {"choices": [{"message": {
            "role": "assistant",
            "parts": [{"inlineData": {"mimeType": "image/png", "data": flatlay_png_b64()}}],
            "content": "",
        }}]}

    content = "Mock stylist reply: pair the navy top with beige bottoms and white sneakers."
    if "Analyze this clothing item" in user_text:
        content = "category: tops\ncolor: navy blue\ntags: casual, cotton, minimalist\nneeds_bottom: yes"
    elif "Distill them into a concise trend brief" in user_text:
        content = "```json\n" + json.dumps(DISTILL) + "\n```"
    elif '"item_ids"' in user_text:
        ids = re.findall(r"id=([A-Za-z0-9_-]+)", user_text)
        content = json.dumps({"item_ids": ids[:4], "why": "mock coordinated pick"})
    elif "personal color season" in user_text:
        content = ("season: Warm Autumn\n"
                   "description: Earthy, warm-toned palette with rich neutral grounding.\n"
                   "best_colors: #A65D47, #1A1A1A, #4A6B53, #E2D7C1, #607480, #FDFBF7\n"
                   "avoid_colors: #FF69B4, #00FF00, #FFFF00, #8B00FF")
    elif "Reply with exactly: OK" in user_text:
        content = "OK"
    elif "magazine-style" in user_text:
        content = ("Crisp navy meets soft neutrals in a look that balances ease with intention — "
                   "a quiet nod to the season's minimalist mood.")

    return {"choices": [{"message": {"role": "assistant", "content": content}}]}


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8123)
