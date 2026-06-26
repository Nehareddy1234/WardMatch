import os
import io
import uuid
import base64
import logging
import asyncio
from pathlib import Path
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Dict, Any

from fastapi import FastAPI, APIRouter, HTTPException, Depends, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, EmailStr
import jwt
from passlib.context import CryptContext
from PIL import Image

from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
EMERGENT_LLM_KEY = os.environ["EMERGENT_LLM_KEY"]
JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGO = os.environ.get("JWT_ALGO", "HS256")

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
security = HTTPBearer()

app = FastAPI()
api = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("altaai")

# ===================== AUTH =====================

class RegisterIn(BaseModel):
    email: EmailStr
    password: str
    name: str

class LoginIn(BaseModel):
    email: EmailStr
    password: str

class UserOut(BaseModel):
    id: str
    email: str
    name: str
    created_at: str

class TokenOut(BaseModel):
    access_token: str
    user: UserOut


def create_token(user_id: str) -> str:
    payload = {
        "sub": user_id,
        "iat": datetime.now(timezone.utc),
        "exp": datetime.now(timezone.utc) + timedelta(days=30),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGO)


async def get_current_user(creds: HTTPAuthorizationCredentials = Depends(security)) -> dict:
    try:
        payload = jwt.decode(creds.credentials, JWT_SECRET, algorithms=[JWT_ALGO])
        user_id = payload.get("sub")
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


@api.post("/auth/register", response_model=TokenOut)
async def register(body: RegisterIn):
    existing = await db.users.find_one({"email": body.email.lower()})
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    user_id = str(uuid.uuid4())
    doc = {
        "id": user_id,
        "email": body.email.lower(),
        "name": body.name,
        "password_hash": pwd_context.hash(body.password),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.users.insert_one(doc)
    token = create_token(user_id)
    return TokenOut(
        access_token=token,
        user=UserOut(id=user_id, email=doc["email"], name=doc["name"], created_at=doc["created_at"]),
    )


@api.post("/auth/login", response_model=TokenOut)
async def login(body: LoginIn):
    user = await db.users.find_one({"email": body.email.lower()})
    if not user or not pwd_context.verify(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    token = create_token(user["id"])
    return TokenOut(
        access_token=token,
        user=UserOut(id=user["id"], email=user["email"], name=user["name"], created_at=user["created_at"]),
    )


@api.get("/auth/me", response_model=UserOut)
async def me(current=Depends(get_current_user)):
    return UserOut(**current)


# ===================== HELPERS =====================

def _shrink_b64(b64: str, max_side: int = 1024) -> str:
    """Shrink incoming base64 image so we don't blow up Gemini payload."""
    try:
        raw = base64.b64decode(b64)
        im = Image.open(io.BytesIO(raw)).convert("RGB")
        w, h = im.size
        if max(w, h) > max_side:
            scale = max_side / max(w, h)
            im = im.resize((int(w * scale), int(h * scale)))
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=85)
        return base64.b64encode(buf.getvalue()).decode("utf-8")
    except Exception as e:
        log.warning(f"shrink_b64 failed: {e}")
        return b64


async def _gemini_image_edit(prompt: str, ref_b64s: List[str]) -> Optional[str]:
    """Edit/generate image with Nano Banana. Returns base64 PNG or None."""
    try:
        chat = LlmChat(api_key=EMERGENT_LLM_KEY, session_id=str(uuid.uuid4()), system_message="You are an expert fashion image editor.")
        chat.with_model("gemini", "gemini-3.1-flash-image-preview").with_params(modalities=["image", "text"])
        files = [ImageContent(image_base64=b) for b in ref_b64s]
        msg = UserMessage(text=prompt, file_contents=files) if files else UserMessage(text=prompt)
        _text, images = await chat.send_message_multimodal_response(msg)
        if images:
            return images[0]["data"]
    except Exception as e:
        log.error(f"Gemini image edit failed: {e}")
    return None


async def _stylist_llm(prompt: str, ref_b64s: List[str], model_provider: str = "anthropic", model_name: str = "claude-sonnet-4-6", system: str = "You are a world-class AI fashion stylist.") -> str:
    try:
        chat = LlmChat(api_key=EMERGENT_LLM_KEY, session_id=str(uuid.uuid4()), system_message=system)
        chat.with_model(model_provider, model_name)
        files = [ImageContent(image_base64=b) for b in ref_b64s]
        msg = UserMessage(text=prompt, file_contents=files) if files else UserMessage(text=prompt)
        resp = await chat.send_message(msg)
        return resp if isinstance(resp, str) else str(resp)
    except Exception as e:
        log.error(f"stylist_llm failed: {e}")
        return "I'm having trouble responding right now. Please try again in a moment."


# ===================== WARDROBE =====================

class WardrobeItem(BaseModel):
    id: str
    user_id: str
    image_b64: str  # cutout
    category: str
    color: str
    tags: List[str] = []
    created_at: str

class AddItemIn(BaseModel):
    image_b64: str  # raw photo (base64)
    category: Optional[str] = None  # if known
    color: Optional[str] = None
    tags: Optional[List[str]] = []

class ItemMetaUpdate(BaseModel):
    category: Optional[str] = None
    color: Optional[str] = None
    tags: Optional[List[str]] = None
    needs_bottom: Optional[bool] = None


@api.post("/wardrobe/items")
async def add_wardrobe_item(body: AddItemIn, current=Depends(get_current_user)):
    shrunk = _shrink_b64(body.image_b64, max_side=900)

    # Background removal via Nano Banana — also straighten/flatten wrinkled garments
    cutout_b64 = await _gemini_image_edit(
        prompt=(
            "Isolate the single clothing item or accessory in this photo. "
            "Remove the background completely and replace it with a clean, "
            "uniform soft cream background (#F4F1EA). "
            "If the garment is wrinkled, folded, crumpled, hanging unevenly, on a hanger, "
            "or laid out poorly, render it as if it were freshly steamed and laid perfectly flat "
            "from a top-down view — smooth fabric, symmetrical silhouette, sleeves/legs "
            "naturally extended, no creases or wrinkles. Show the item in its most flattering, "
            "catalog-ready arrangement. Keep the EXACT same color, pattern, fabric, hardware, "
            "and design — do not change the garment itself. "
            "Center it with even margins. High-end fashion catalog cutout, editorial photography, "
            "soft even lighting, sharp focus. Return only the edited image."
        ),
        ref_b64s=[shrunk],
    )
    cutout = cutout_b64 or shrunk

    # Classify category + color + needs_bottom via Claude vision
    category = body.category
    color = body.color
    tags = body.tags or []
    needs_bottom = False  # only meaningful when category == "dresses"
    ai_meta = await _stylist_llm(
        prompt=(
            "Analyze this clothing item. Reply in this exact format, four lines, no extra text:\n"
            "category: <one of tops, bottoms, dresses, outerwear, shoes, accessories>\n"
            "color: <one or two word dominant color, e.g. 'navy blue' or 'cream'>\n"
            "tags: <3 short comma-separated style tags, e.g. 'casual, cotton, minimalist'>\n"
            "needs_bottom: <yes or no>\n"
            "Rules for needs_bottom:\n"
            "- Answer 'yes' ONLY if this is a top-style garment that REQUIRES a separate bottom to be worn — "
            "this includes Indian kurtis/kurtas (long tunics), long shirts, tunic tops, blouses, crop tops, "
            "any top, sweater, t-shirt, hoodie, jacket, outerwear, or any item that does not cover the legs.\n"
            "- Answer 'no' if this is a complete one-piece garment that is worn WITHOUT a separate bottom — "
            "this includes western dresses, frocks, gowns, maxi dresses, midi dresses, mini dresses, "
            "jumpsuits, rompers, sarees, lehengas, anarkalis, abayas, full-length kaftans, robes.\n"
            "- For bottoms, shoes, accessories: answer 'no'."
        ),
        ref_b64s=[shrunk],
    )
    for line in ai_meta.splitlines():
        line = line.strip().lower()
        if line.startswith("category:") and not category:
            category = line.split(":", 1)[1].strip()
        elif line.startswith("color:") and not color:
            color = line.split(":", 1)[1].strip()
        elif line.startswith("tags:") and not tags:
            tags = [t.strip() for t in line.split(":", 1)[1].split(",") if t.strip()]
        elif line.startswith("needs_bottom:"):
            needs_bottom = line.split(":", 1)[1].strip().startswith("y")

    item = {
        "id": str(uuid.uuid4()),
        "user_id": current["id"],
        "image_b64": cutout,
        "category": (category or "tops").lower(),
        "color": (color or "neutral").lower(),
        "tags": tags[:5],
        "needs_bottom": bool(needs_bottom),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.wardrobe.insert_one(dict(item))
    item.pop("_id", None)
    return item


@api.get("/wardrobe/items")
async def list_wardrobe(category: Optional[str] = None, current=Depends(get_current_user)):
    q: Dict[str, Any] = {"user_id": current["id"]}
    if category and category.lower() != "all":
        q["category"] = category.lower()
    items = await db.wardrobe.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)
    return items


@api.get("/wardrobe/items/{item_id}")
async def get_item(item_id: str, current=Depends(get_current_user)):
    item = await db.wardrobe.find_one({"id": item_id, "user_id": current["id"]}, {"_id": 0})
    if not item:
        raise HTTPException(404, "Item not found")
    return item


@api.patch("/wardrobe/items/{item_id}")
async def update_item(item_id: str, body: ItemMetaUpdate, current=Depends(get_current_user)):
    update = {k: v for k, v in body.dict().items() if v is not None}
    if not update:
        return {"ok": True}
    res = await db.wardrobe.update_one({"id": item_id, "user_id": current["id"]}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(404, "Item not found")
    item = await db.wardrobe.find_one({"id": item_id, "user_id": current["id"]}, {"_id": 0})
    return item


@api.delete("/wardrobe/items/{item_id}")
async def delete_item(item_id: str, current=Depends(get_current_user)):
    await db.wardrobe.delete_one({"id": item_id, "user_id": current["id"]})
    return {"ok": True}


# ===================== OUTFITS =====================

class GenerateOutfitIn(BaseModel):
    occasion: Optional[str] = "casual everyday"
    style_note: Optional[str] = None

class TryOnIn(BaseModel):
    outfit_id: str
    selfie_b64: Optional[str] = None  # if provided, tries on user; else generic model


def _pick_items(items: List[dict]) -> List[dict]:
    """Heuristic: pick one of (top|dress|kurti+bottoms), one shoes, maybe outerwear/accessories.

    Smart handling of dresses:
    - If picked dress has needs_bottom=True (e.g. kurti, long tunic, long shirt) -> ALSO add bottoms.
    - Otherwise (frock, gown, maxi/midi/mini dress, jumpsuit) -> no bottoms.
    """
    by_cat: Dict[str, List[dict]] = {}
    for it in items:
        by_cat.setdefault(it["category"], []).append(it)
    chosen: List[dict] = []
    import random

    use_dress = "dresses" in by_cat and (random.random() < 0.4 or "tops" not in by_cat)
    if use_dress:
        dress = random.choice(by_cat["dresses"])
        chosen.append(dress)
        # If the dress needs a bottom (kurti / long tunic / long shirt), pair it
        if dress.get("needs_bottom") and "bottoms" in by_cat:
            chosen.append(random.choice(by_cat["bottoms"]))
    else:
        if "tops" in by_cat:
            top = random.choice(by_cat["tops"])
            chosen.append(top)
            # If the "top" is actually flagged needs_bottom=False (very rare e.g. romper miscategorized),
            # still try to add bottoms for tops by default
            if "bottoms" in by_cat:
                chosen.append(random.choice(by_cat["bottoms"]))
        elif "bottoms" in by_cat:
            chosen.append(random.choice(by_cat["bottoms"]))

    if "shoes" in by_cat:
        chosen.append(random.choice(by_cat["shoes"]))
    if "outerwear" in by_cat and random.random() < 0.6:
        chosen.append(random.choice(by_cat["outerwear"]))
    if "accessories" in by_cat and random.random() < 0.5:
        chosen.append(random.choice(by_cat["accessories"]))
    return chosen


@api.post("/outfits/generate")
async def generate_outfit(body: GenerateOutfitIn, current=Depends(get_current_user)):
    items = await db.wardrobe.find({"user_id": current["id"]}, {"_id": 0}).to_list(500)
    if len(items) < 2:
        raise HTTPException(400, "Add at least 2 wardrobe items to generate an outfit.")

    chosen = _pick_items(items)
    if not chosen:
        chosen = items[:3]

    # Stylist text rationale
    summary = ", ".join([f"{i['color']} {i['category']}" for i in chosen])
    rationale = await _stylist_llm(
        prompt=(
            f"I'm building an outfit for {body.occasion}. The pieces are: {summary}. "
            f"{('Extra style note: ' + body.style_note) if body.style_note else ''} "
            "Write a short, magazine-style 2-sentence stylist rationale for this look. "
            "Be evocative but specific."
        ),
        ref_b64s=[],
    )

    # Flat-lay composite via Nano Banana
    flatlay_b64 = await _gemini_image_edit(
        prompt=(
            "Create a single editorial flat-lay photograph composing these clothing items "
            "neatly arranged on a soft cream background (#F4F1EA). High-end fashion magazine "
            "style, top-down view, soft shadows, balanced negative space. Do not add new items. "
            "Use only the garments shown. Return a single image."
        ),
        ref_b64s=[_shrink_b64(i["image_b64"], 600) for i in chosen[:5]],
    )

    outfit = {
        "id": str(uuid.uuid4()),
        "user_id": current["id"],
        "item_ids": [i["id"] for i in chosen],
        "occasion": body.occasion,
        "rationale": rationale,
        "flatlay_b64": flatlay_b64 or "",
        "tryon_b64": "",
        "saved": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.outfits.insert_one(dict(outfit))
    outfit.pop("_id", None)
    outfit["items"] = chosen
    return outfit


@api.post("/outfits/tryon")
async def tryon(body: TryOnIn, current=Depends(get_current_user)):
    outfit = await db.outfits.find_one({"id": body.outfit_id, "user_id": current["id"]}, {"_id": 0})
    if not outfit:
        raise HTTPException(404, "Outfit not found")
    items = await db.wardrobe.find({"id": {"$in": outfit["item_ids"]}, "user_id": current["id"]}, {"_id": 0}).to_list(50)
    refs = [_shrink_b64(i["image_b64"], 600) for i in items[:5]]
    if body.selfie_b64:
        refs = [_shrink_b64(body.selfie_b64, 900)] + refs
        prompt = (
            "Generate a photorealistic full-body try-on image of the person in the first image "
            "wearing the outfit composed of the following garments. Keep the person's face, hair, "
            "and skin tone identical. Studio lighting, soft cream backdrop, fashion editorial style."
        )
    else:
        prompt = (
            "Generate a photorealistic full-body fashion editorial photo of a model wearing the outfit "
            "composed of the following garments. Studio lighting, soft cream backdrop, magazine style. "
            "Do not change the garments."
        )
    tryon_b64 = await _gemini_image_edit(prompt, refs)
    if not tryon_b64:
        raise HTTPException(500, "Could not generate try-on image.")
    await db.outfits.update_one({"id": body.outfit_id}, {"$set": {"tryon_b64": tryon_b64}})
    outfit["tryon_b64"] = tryon_b64
    return outfit


@api.get("/outfits")
async def list_outfits(saved_only: bool = False, current=Depends(get_current_user)):
    q: Dict[str, Any] = {"user_id": current["id"]}
    if saved_only:
        q["saved"] = True
    outs = await db.outfits.find(q, {"_id": 0}).sort("created_at", -1).to_list(200)
    return outs


@api.get("/outfits/{outfit_id}")
async def get_outfit(outfit_id: str, current=Depends(get_current_user)):
    outfit = await db.outfits.find_one({"id": outfit_id, "user_id": current["id"]}, {"_id": 0})
    if not outfit:
        raise HTTPException(404, "Outfit not found")
    items = await db.wardrobe.find({"id": {"$in": outfit["item_ids"]}, "user_id": current["id"]}, {"_id": 0}).to_list(50)
    outfit["items"] = items
    return outfit


@api.post("/outfits/{outfit_id}/save")
async def save_outfit(outfit_id: str, current=Depends(get_current_user)):
    res = await db.outfits.update_one({"id": outfit_id, "user_id": current["id"]}, {"$set": {"saved": True}})
    if res.matched_count == 0:
        raise HTTPException(404, "Outfit not found")
    return {"ok": True}


@api.delete("/outfits/{outfit_id}")
async def delete_outfit(outfit_id: str, current=Depends(get_current_user)):
    await db.outfits.delete_one({"id": outfit_id, "user_id": current["id"]})
    return {"ok": True}


# ===================== STYLIST CHAT =====================

class ChatIn(BaseModel):
    message: str
    image_b64: Optional[str] = None
    model: Optional[str] = "claude"  # 'claude' | 'gpt' | 'gemini'
    session_id: Optional[str] = None


MODEL_MAP = {
    "claude": ("anthropic", "claude-sonnet-4-6"),
    "gpt": ("openai", "gpt-5.2"),
    "gemini": ("gemini", "gemini-3.1-pro-preview"),
}


@api.post("/stylist/chat")
async def stylist_chat(body: ChatIn, current=Depends(get_current_user)):
    sess_id = body.session_id or str(uuid.uuid4())
    provider, model_name = MODEL_MAP.get(body.model or "claude", MODEL_MAP["claude"])

    # Load history (last 12 messages)
    history = await db.stylist_chats.find(
        {"user_id": current["id"], "session_id": sess_id}, {"_id": 0}
    ).sort("created_at", 1).to_list(50)

    system_msg = (
        "You are AltaAI, a world-class AI fashion stylist. You give specific, actionable, "
        "warm but expert advice. Reference colors, silhouettes, fabrics, occasions. "
        "Keep responses concise (under 150 words) and conversational."
    )
    # Build context: prepend history as plain text since LlmChat sessions are per-call.
    history_text = "\n".join([f"User: {h['user_text']}\nStylist: {h['ai_text']}" for h in history[-6:]])
    full_prompt = (history_text + "\n\nUser: " + body.message) if history_text else body.message

    refs = []
    if body.image_b64:
        refs = [_shrink_b64(body.image_b64, 900)]

    reply = await _stylist_llm(full_prompt, refs, provider, model_name, system_msg)

    msg_doc = {
        "id": str(uuid.uuid4()),
        "user_id": current["id"],
        "session_id": sess_id,
        "user_text": body.message,
        "user_image_b64": refs[0] if refs else "",
        "ai_text": reply,
        "model": body.model,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.stylist_chats.insert_one(dict(msg_doc))
    msg_doc.pop("_id", None)
    return {"session_id": sess_id, "message": msg_doc}


@api.get("/stylist/history")
async def stylist_history(session_id: Optional[str] = None, current=Depends(get_current_user)):
    q: Dict[str, Any] = {"user_id": current["id"]}
    if session_id:
        q["session_id"] = session_id
    msgs = await db.stylist_chats.find(q, {"_id": 0}).sort("created_at", 1).to_list(200)
    return msgs


# ===================== COLOR ANALYSIS =====================

class ColorAnalysisIn(BaseModel):
    selfie_b64: str


@api.post("/color-analysis")
async def color_analysis(body: ColorAnalysisIn, current=Depends(get_current_user)):
    shrunk = _shrink_b64(body.selfie_b64, 800)
    prompt = (
        "Analyze the person's complexion, hair, and eye color in this photo to determine their "
        "personal color season (Spring / Summer / Autumn / Winter). Then return your answer in "
        "this exact format:\n"
        "season: <season>\n"
        "description: <one-sentence elegant description of their palette>\n"
        "best_colors: <comma separated list of exactly 6 hex codes that flatter them, e.g. #A65D47, #1A1A1A>\n"
        "avoid_colors: <comma separated list of exactly 4 hex codes to avoid>"
    )
    raw = await _stylist_llm(prompt, [shrunk])
    parsed = {"season": "", "description": "", "best_colors": [], "avoid_colors": []}
    for line in raw.splitlines():
        s = line.strip()
        sl = s.lower()
        if sl.startswith("season:"):
            parsed["season"] = s.split(":", 1)[1].strip()
        elif sl.startswith("description:"):
            parsed["description"] = s.split(":", 1)[1].strip()
        elif sl.startswith("best_colors:"):
            parsed["best_colors"] = [c.strip() for c in s.split(":", 1)[1].split(",") if c.strip().startswith("#")]
        elif sl.startswith("avoid_colors:"):
            parsed["avoid_colors"] = [c.strip() for c in s.split(":", 1)[1].split(",") if c.strip().startswith("#")]

    if not parsed["best_colors"]:
        parsed["best_colors"] = ["#A65D47", "#1A1A1A", "#4A6B53", "#E2D7C1", "#607480", "#FDFBF7"]
    if not parsed["avoid_colors"]:
        parsed["avoid_colors"] = ["#FF69B4", "#00FF00", "#FFFF00", "#8B00FF"]
    if not parsed["season"]:
        parsed["season"] = "Warm Autumn"
    if not parsed["description"]:
        parsed["description"] = "Earthy, warm-toned palette with rich neutral grounding."

    doc = {
        "id": str(uuid.uuid4()),
        "user_id": current["id"],
        **parsed,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.color_profiles.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@api.get("/color-analysis/latest")
async def latest_color_analysis(current=Depends(get_current_user)):
    doc = await db.color_profiles.find_one({"user_id": current["id"]}, {"_id": 0}, sort=[("created_at", -1)])
    return doc or {}


# ===================== SHOP (mocked) =====================

MOCK_PRODUCTS = [
    {"id": "p1", "brand": "Toteme", "name": "Tailored Wool Trousers", "price": 410, "category": "bottoms",
     "image_url": "https://images.unsplash.com/photo-1594633312681-425c7b97ccd1?w=600&q=80"},
    {"id": "p2", "brand": "The Row", "name": "Cashmere Crewneck", "price": 690, "category": "tops",
     "image_url": "https://images.unsplash.com/photo-1620799140408-edc6dcb6d633?w=600&q=80"},
    {"id": "p3", "brand": "Jacquemus", "name": "Linen Midi Dress", "price": 540, "category": "dresses",
     "image_url": "https://images.unsplash.com/photo-1572804013309-59a88b7e92f1?w=600&q=80"},
    {"id": "p4", "brand": "Khaite", "name": "Leather Trench Coat", "price": 2200, "category": "outerwear",
     "image_url": "https://images.unsplash.com/photo-1539109136881-3be0616acf4b?w=600&q=80"},
    {"id": "p5", "brand": "Manolo Blahnik", "name": "Classic Pumps", "price": 745, "category": "shoes",
     "image_url": "https://images.unsplash.com/photo-1543163521-1bf539c55dd2?w=600&q=80"},
    {"id": "p6", "brand": "Bottega Veneta", "name": "Knit Crossbody", "price": 1850, "category": "accessories",
     "image_url": "https://images.unsplash.com/photo-1591561954557-26941169b49e?w=600&q=80"},
    {"id": "p7", "brand": "Lemaire", "name": "Croissant Bag", "price": 1480, "category": "accessories",
     "image_url": "https://images.unsplash.com/photo-1584917865442-de89df76afd3?w=600&q=80"},
    {"id": "p8", "brand": "Studio Nicholson", "name": "Wide-Leg Denim", "price": 295, "category": "bottoms",
     "image_url": "https://images.unsplash.com/photo-1542272604-787c3835535d?w=600&q=80"},
    {"id": "p9", "brand": "Acne Studios", "name": "Wool Overcoat", "price": 1100, "category": "outerwear",
     "image_url": "https://images.unsplash.com/photo-1591047139829-d91aecb6caea?w=600&q=80"},
    {"id": "p10", "brand": "Aeyde", "name": "Sling-Back Loafers", "price": 380, "category": "shoes",
     "image_url": "https://images.unsplash.com/photo-1582897085656-c636d006a246?w=600&q=80"},
    {"id": "p11", "brand": "Cos", "name": "Silk Blouse", "price": 135, "category": "tops",
     "image_url": "https://images.unsplash.com/photo-1551489186-cf8726f514f8?w=600&q=80"},
    {"id": "p12", "brand": "Reformation", "name": "Midi Slip Dress", "price": 248, "category": "dresses",
     "image_url": "https://images.unsplash.com/photo-1469334031218-e382a71b716b?w=600&q=80"},
]


@api.get("/shop/products")
async def shop_products(category: Optional[str] = None):
    if category and category.lower() != "all":
        return [p for p in MOCK_PRODUCTS if p["category"] == category.lower()]
    return MOCK_PRODUCTS


# ===================== HEALTH =====================

@api.get("/")
async def root():
    return {"app": "AltaAI", "status": "ok"}


app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
