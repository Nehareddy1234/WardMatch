import os
import io
import re
import json
import html
import base64
import asyncio
import logging
import random
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional, Dict, Any, Tuple, Literal

import httpx
from fastapi import FastAPI, APIRouter, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from PIL import Image

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

app = FastAPI()


@app.on_event("startup")
async def _warm_photo_model():
    """Load the segmentation model in the background so the first upload is fast."""
    if os.environ.get("WARDMATCH_SKIP_WARMUP"):
        return
    def load():
        try:
            from product_photo import warm_up
            warm_up()
        except Exception as exc:  # Model missing/offline: cleanup reports it on first use.
            logging.getLogger(__name__).warning("Photo model warm-up skipped: %s", exc)
    asyncio.get_running_loop().run_in_executor(None, load)
api = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("wardmatch")

EMERGENT_PROXY_URL = os.environ.get("EMERGENT_PROXY_URL", "https://integrations.emergentagent.com/llm")

MODEL_MAP = {
    "claude": ("anthropic", "claude-sonnet-4-6"),
    "gpt": ("openai", "gpt-5.2"),
    "gemini": ("gemini", "gemini-3.1-pro-preview"),
}
IMAGE_MODEL = "gemini-3.1-flash-image-preview"

STYLIST_SYSTEM = (
    "You are AltaAI, a world-class AI fashion stylist. You give specific, actionable, "
    "warm but expert advice. Reference colors, silhouettes, fabrics, occasions. "
    "Keep responses concise (under 150 words) and conversational."
)

TREND_FEEDS = [
    ("Vogue", "https://www.vogue.com/feed/rss"),
    ("Harper's Bazaar", "https://www.harpersbazaar.com/rss/all.xml"),
    ("Elle", "https://www.elle.com/rss/all.xml"),
    ("Glamour", "https://www.glamour.com/feed/rss"),
]

FASHION_KEYWORDS = (
    "fashion", "trend", "outfit", "style", "styling", "runway", "collection",
    "dress", "wear", "wearing", "designer", "denim", "tailoring", "silhouette",
    "spring", "summer", "fall", "winter", "couture", "street style", "sneaker",
    "handbag", "jewelry", "aesthetic", "capsule", "wardrobe", "skirt", "blazer",
)

TREND_TTL_HOURS = 24
TRENDS_CACHE_PATH = Path(os.environ.get("TRENDS_CACHE_FILE", str(ROOT_DIR / "trends_cache.json")))

_rembg_session = None


def _detect_mime(b64: str) -> str:
    try:
        im = Image.open(io.BytesIO(base64.b64decode(b64)))
        fmt = (im.format or "JPEG").upper()
        return {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp", "GIF": "image/gif"}.get(fmt, "image/jpeg")
    except Exception:
        return "image/jpeg"


def _shrink_b64(b64: str, max_side: int = 1024) -> str:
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
        log.warning("shrink_b64 failed: %s", type(e).__name__)
        return b64


def _local_remove_bg(b64: str, max_side: int = 900) -> str:
    global _rembg_session
    try:
        from rembg import remove
        from rembg import new_session as rembg_new_session
        if _rembg_session is None:
            _rembg_session = rembg_new_session("u2net")
        raw = base64.b64decode(b64)
        im = Image.open(io.BytesIO(raw)).convert("RGBA")
        w, h = im.size
        if max(w, h) > max_side:
            scale = max_side / max(w, h)
            im = im.resize((int(w * scale), int(h * scale)))
        out = remove(im, session=_rembg_session).convert("RGBA")
        bg = Image.new("RGB", out.size, (244, 241, 234))
        bg.paste(out, (0, 0), out)
        buf = io.BytesIO()
        bg.save(buf, format="JPEG", quality=90)
        return base64.b64encode(buf.getvalue()).decode("utf-8")
    except Exception as e:
        log.warning("local_remove_bg failed: %s", type(e).__name__)
        return b64


async def _emergent_chat(api_key: str, provider: str, model: str, system: str,
                         text: str, ref_b64s: List[str], response_format: Optional[dict] = None) -> Dict[str, Any]:
    messages: List[Dict[str, Any]] = [{"role": "system", "content": system}]
    user_content: List[Dict[str, Any]] = [{"type": "text", "text": text}]
    for b in ref_b64s:
        mime = _detect_mime(b)
        user_content.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b}"}})
    messages.append({"role": "user", "content": user_content})
    body: Dict[str, Any] = {"model": model, "messages": messages, "max_tokens": 1024}
    if response_format:
        body["response_format"] = response_format
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    try:
        async with httpx.AsyncClient(timeout=180) as client:
            r = await client.post(f"{EMERGENT_PROXY_URL}/v1/chat/completions",
                                  headers=headers, json=body)
        if r.status_code in (401, 403):
            raise HTTPException(401, "Invalid Emergent API key or authorization failed.")
        if r.status_code != 200:
            detail = r.text[:500]
            try:
                detail = (r.json().get("error", {}) or {}).get("message") or detail
            except Exception:
                pass
            raise HTTPException(502, f"Emergent proxy error {r.status_code}: {detail}")
        data = r.json()
        content = (data.get("choices") or [{}])[0].get("message", {}).get("content", "")
        return {"text": content.strip(), "raw": data}
    except HTTPException:
        raise
    except Exception as e:
        log.error("emergent_chat failed (%s): %s", provider, type(e).__name__)
        raise HTTPException(502, f"LLM request failed: {type(e).__name__}")


async def _emergent_image_edit(api_key: str, prompt: str, ref_b64s: List[str]) -> Optional[str]:
    messages: List[Dict[str, Any]] = [{"role": "system", "content": "You are an expert fashion image editor."}]
    user_content: List[Dict[str, Any]] = [{"type": "text", "text": prompt}]
    for b in ref_b64s:
        mime = _detect_mime(b)
        user_content.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b}"}})
    messages.append({"role": "user", "content": user_content})
    body: Dict[str, Any] = {
        "model": IMAGE_MODEL,
        "messages": messages,
        "max_tokens": 1024,
    }
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    try:
        async with httpx.AsyncClient(timeout=240) as client:
            r = await client.post(f"{EMERGENT_PROXY_URL}/v1/chat/completions",
                                  headers=headers, json=body)
        if r.status_code in (401, 403):
            raise HTTPException(401, "AI authorization failed. Update your key in Settings.")
        if r.status_code != 200:
            detail = r.text[:300]
            try:
                detail = (r.json().get("error", {}) or {}).get("message") or detail
            except Exception:
                pass
            log.warning("emergent image edit status %s: %s", r.status_code, detail)
            return None
        data = r.json()
        choices = data.get("choices") or []
        if choices:
            msg = choices[0].get("message", {})
            parts = msg.get("parts") or []
            for p in parts:
                blob = p.get("inlineData") or p.get("inline_data") or {}
                if blob.get("data"):
                    return blob["data"]
            content = msg.get("content", "")
            if content and not content.startswith("{"):
                return None
    except HTTPException:
        raise
    except Exception as e:
        log.warning("emergent image edit failed: %s", type(e).__name__)
    return None


async def _llm_text(api_key: str, prompt: str, ref_b64s: List[str],
                     model_provider: str, model_name: str, system: str) -> str:
    try:
        result = await _emergent_chat(api_key, model_provider, model_name, system, prompt, ref_b64s)
        return result["text"]
    except HTTPException:
        raise
    except Exception as e:
        log.error("llm_text failed: %s", type(e).__name__)
        return "I'm having trouble responding right now. Please try again in a moment."


class ProcessItemIn(BaseModel):
    image_b64: str
    api_key: str
    category: Optional[str] = None
    color: Optional[str] = None
    tags: Optional[List[str]] = []

class GenerateOutfitIn(BaseModel):
    occasion: Optional[str] = "casual everyday"
    style_note: Optional[str] = None
    items: List[Dict[str, Any]]
    api_key: str
    trend_aware: bool = False

class TrendsIn(BaseModel):
    api_key: Optional[str] = None
    refresh: bool = False

class TryOnIn(BaseModel):
    items: List[Dict[str, Any]]
    selfie_b64: Optional[str] = None
    api_key: str

class ChatIn(BaseModel):
    message: str
    image_b64: Optional[str] = None
    model: Optional[str] = "claude"
    history: List[Dict[str, str]] = []
    api_key: str

class ColorAnalysisIn(BaseModel):
    selfie_b64: str
    api_key: str

class TestKeyIn(BaseModel):
    api_key: str
    model: Optional[str] = "claude"


class ProductPhotoIn(BaseModel):
    image_b64: str
    shadow: bool = False
    model: Literal["isnet-general-use", "birefnet-general-lite"] = "birefnet-general-lite"
    ghost: bool = True
    smooth_wrinkles: bool = False
    rotation_degrees: Optional[float] = Field(default=None, ge=-45, le=45, allow_inf_nan=False)


_photo_semaphore = asyncio.Semaphore(1)


@api.post("/photos/classify")
async def classify_photo(body: ProductPhotoIn):
    if len(body.image_b64) > 24_000_000:
        raise HTTPException(413, "Photo is too large. Use an image smaller than 18 MB.")
    try:
        raw = base64.b64decode(body.image_b64, validate=True)
        image = Image.open(io.BytesIO(raw))
        if image.width * image.height > 40_000_000:
            raise ValueError("Image dimensions too large")
        image.load()
    except Exception:
        raise HTTPException(422, "Could not read this image. Use a smaller PNG or JPEG.")
    async with _photo_semaphore:
        try:
            from clothing_classifier import classify_clothing
            return await asyncio.to_thread(classify_clothing, image)
        except Exception:
            log.exception("Local classification failed")
            raise HTTPException(503, "Local classification unavailable. Check model download and Python dependencies. You can still label and save manually.")


@api.post("/photos/cleanup")
async def cleanup_photo(body: ProductPhotoIn):
    """Local CPU processing only: no key and no external image service."""
    if len(body.image_b64) > 24_000_000:
        raise HTTPException(413, "Photo is too large. Use an image smaller than 18 MB.")
    try:
        raw = base64.b64decode(body.image_b64, validate=True)
    except (ValueError, base64.binascii.Error):
        raise HTTPException(422, "Invalid image encoding.")

    def process():
        from tempfile import TemporaryDirectory
        from uuid import uuid4
        from product_photo import clean_product_photo, CleanupOptions
        with TemporaryDirectory(prefix="wardmatch-photo-") as directory:
            source = Path(directory) / (uuid4().hex + ".png")
            target = Path(directory) / "clean.png"
            source.write_bytes(raw)
            result = clean_product_photo(source, target, CleanupOptions(
                model=body.model, shadow=body.shadow, rotation_degrees=body.rotation_degrees,
                smooth_wrinkles=body.smooth_wrinkles, ghost=body.ghost,
                review_dir=ROOT_DIR / "needs_review",
            ))
            if result.status != "ok":
                message = "Could not read this image." if result.status == "skipped" else "The garment mask is too small. A copy was kept in the backend needs_review folder. Disable cleanup to save the original."
                raise HTTPException(422, message)
            return {"image_b64": base64.b64encode(target.read_bytes()).decode("ascii"),
                    "rotation_degrees": result.rotation_degrees,
                    "cropped": "cropped" in result.warnings}
    async with _photo_semaphore:
        try:
            return await asyncio.to_thread(process)
        except HTTPException:
            raise
        except Exception:
            log.exception("Local product photo cleanup failed")
            raise HTTPException(503, "Local cleanup failed. Check Python dependencies/model download, or disable cleanup and save the original.")


class ReshapeIn(BaseModel):
    image_b64: str
    look: Literal["flat", "held", "ghost"] = "flat"
    # What the piece is, so the AI keeps it that way and the result can be checked.
    category: Optional[Literal["tops", "bottoms", "dresses", "outerwear", "shoes", "accessories"]] = None
    tags: List[str] = Field(default_factory=list, max_length=30)
    # Refine: a short change to an already enhanced photo, instead of a look.
    instruction: Optional[str] = Field(default=None, max_length=300)


class LightingIn(BaseModel):
    image_b64: str


class RotateIn(BaseModel):
    image_b64: str
    degrees: float = Field(ge=-180, le=180)


@api.post("/photos/rotate")
async def rotate_clean_photo(body: RotateIn):
    """Offline manual alignment of a finished photo."""
    if len(body.image_b64) > 24_000_000:
        raise HTTPException(413, "Photo is too large.")
    from photo_enhance import rotate_photo
    try:
        return {"image_b64": await asyncio.to_thread(rotate_photo, body.image_b64, body.degrees)}
    except (ValueError, OSError):
        raise HTTPException(422, "Could not read this image.")


@api.post("/photos/enhance")
async def enhance_photo(body: LightingIn):
    """Offline: softens creases on the real photo. Nothing is redrawn or uploaded."""
    if len(body.image_b64) > 24_000_000:
        raise HTTPException(413, "Photo is too large.")
    from photo_enhance import enhance_real
    try:
        return {"image_b64": await asyncio.to_thread(enhance_real, body.image_b64)}
    except (ValueError, OSError):
        raise HTTPException(422, "Could not read this image.")


class CutoutIn(BaseModel):
    image_b64: str
    enhance: bool = False  # soften creases first, offline


@api.post("/photos/cutout")
async def cutout_photo(body: CutoutIn):
    """Offline: transparent, trimmed garment plus its proportions, for the mannequin."""
    if len(body.image_b64) > 24_000_000:
        raise HTTPException(413, "Photo is too large.")
    from garment_cutout import make_cutout
    async with _photo_semaphore:
        try:
            return await asyncio.to_thread(make_cutout, body.image_b64, enhance=body.enhance)
        except (ValueError, OSError) as exc:
            raise HTTPException(422, "Could not find a garment in this photo.") from exc
        except Exception:
            log.exception("Cutout failed")
            raise HTTPException(503, "Could not cut out this photo. Check the Python service.")


@api.post("/photos/fix-lighting")
async def fix_photo_lighting(body: LightingIn):
    """Offline exposure and sharpness repair."""
    if len(body.image_b64) > 24_000_000:
        raise HTTPException(413, "Photo is too large.")
    from photo_enhance import fix_lighting
    try:
        return {"image_b64": await asyncio.to_thread(fix_lighting, body.image_b64)}
    except (ValueError, OSError):
        raise HTTPException(422, "Could not read this image.")


def _reshape_provider() -> str:
    """Free Hugging Face demo by default; Gemini only when explicitly chosen and keyed."""
    return os.environ.get("RESHAPE_PROVIDER", "huggingface").strip().lower()


@api.get("/photos/reshape/status")
async def reshape_status():
    from gemini_reshape import configured
    provider = _reshape_provider()
    if provider == "gemini":
        return {"configured": configured(), "provider": "gemini", "paid": True}
    return {"configured": True, "provider": "huggingface", "paid": False}


@api.post("/photos/reshape")
async def reshape_photo(body: ReshapeIn):
    """Opt-in: sends the cleaned photo to the configured image-edit service (third party)."""
    if len(body.image_b64) > 24_000_000:
        raise HTTPException(413, "Photo is too large.")
    instruction = (body.instruction or "").strip() or None
    from garment_prompts import look_prompt, refine_prompt
    prompt = refine_prompt(instruction, body.category, body.tags) if instruction else look_prompt(body.look, body.category, body.tags)
    load_dotenv(ROOT_DIR / ".env", override=True)  # Pick up a newly pasted HF_TOKEN without a restart.
    try:
        if _reshape_provider() == "gemini":
            from gemini_reshape import reshape, ReshapeError
            try:
                image_b64, mime = await reshape(body.image_b64, prompt)
            except ReshapeError as exc:
                raise HTTPException(exc.status, str(exc))
        else:
            from hf_reshape import reshape_sync, HFReshapeError
            try:
                image_b64, mime = await asyncio.to_thread(reshape_sync, body.image_b64, prompt)
            except HFReshapeError as exc:
                raise HTTPException(exc.status, str(exc))
    except (ValueError, OSError):
        raise HTTPException(422, "Invalid image encoding.")
    from photo_enhance import white_backdrop
    try:
        image_b64, mime = await asyncio.to_thread(white_backdrop, image_b64), "image/png"
    except Exception:
        log.exception("Could not whiten the backdrop; returning it as generated")
    if not instruction:  # A refinement may change colour on purpose.
        from photo_enhance import match_colors
        try:
            image_b64, mime = await asyncio.to_thread(match_colors, image_b64, body.image_b64), "image/png"
        except Exception:
            log.exception("Colour matching failed; returning the AI photo as generated")
    different = False
    if body.category:
        def check() -> bool:
            from clothing_classifier import classify_clothing, is_different_garment
            return is_different_garment(classify_clothing(Image.open(io.BytesIO(base64.b64decode(image_b64)))), body.category)
        try:
            different = await asyncio.to_thread(check)
        except Exception:
            log.exception("Could not check the generated garment type")
    return {"image_b64": image_b64, "mime": mime, "different_garment": different}


@api.post("/ai/process-item")
async def process_item(body: ProcessItemIn):
    shrunk = _shrink_b64(body.image_b64, max_side=900)
    cutout_b64 = await asyncio.to_thread(_local_remove_bg, shrunk, max_side=900)
    cutout = cutout_b64 or shrunk
    category = body.category
    color = body.color
    tags = body.tags or []
    needs_bottom = False
    meta_prompt = (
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
    )
    ai_meta = ""
    for provider, model_name in [("anthropic", "claude-sonnet-4-6"), ("gemini", "gemini-2.5-flash")]:
        try:
            ai_meta = await _llm_text(
                api_key=body.api_key, prompt=meta_prompt, ref_b64s=[shrunk],
                model_provider=provider, model_name=model_name,
                system="You are a world-class AI fashion stylist.",
            )
            if ai_meta and "I'm having trouble" not in ai_meta:
                break
        except HTTPException as e:
            if e.status_code in (401, 403):
                raise
            ai_meta = ""
        except Exception as e:
            log.warning("meta extraction via %s failed: %s", provider, type(e).__name__)
            ai_meta = ""
    if not ai_meta:
        raise HTTPException(502, "Photo tagging failed. Retry or add this item manually.")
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
    if category not in {"tops", "bottoms", "dresses", "outerwear", "shoes", "accessories"} or not color:
        raise HTTPException(502, "Photo tagging returned invalid labels. Add this item manually.")
    return {"image_b64": cutout, "category": (category or "tops").lower(), "color": (color or "neutral").lower(), "tags": tags[:5], "needs_bottom": bool(needs_bottom)}


def _pick_items(items: List[dict]) -> List[dict]:
    by_cat: Dict[str, List[dict]] = {}
    for it in items:
        by_cat.setdefault(it["category"], []).append(it)
    chosen: List[dict] = []
    use_dress = "dresses" in by_cat and (random.random() < 0.4 or "tops" not in by_cat)
    if use_dress:
        dress = random.choice(by_cat["dresses"])
        chosen.append(dress)
        if dress.get("needs_bottom") and "bottoms" in by_cat:
            chosen.append(random.choice(by_cat["bottoms"]))
    else:
        if "tops" in by_cat:
            top = random.choice(by_cat["tops"])
            chosen.append(top)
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


def _strip_html(text: str) -> str:
    clean = re.sub(r"<[^>]+>", " ", text or "")
    clean = html.unescape(clean)
    return re.sub(r"\s+", " ", clean).strip()


def _parse_feed_bytes(content: bytes) -> List[Dict[str, str]]:
    try:
        root = ET.fromstring(content)
    except ET.ParseError:
        return []
    entries: List[Dict[str, str]] = []
    for item in root.iter("item"):
        title = (item.findtext("title") or "").strip()
        if title:
            entries.append({
                "title": title,
                "description": _strip_html(item.findtext("description") or "")[:300],
                "link": (item.findtext("link") or "").strip(),
            })
    if not entries:
        ns = {"a": "http://www.w3.org/2005/Atom"}
        for e in root.findall(".//a:entry", ns):
            title = (e.findtext("a:title", namespaces=ns) or "").strip()
            if not title:
                continue
            desc = e.findtext("a:summary", namespaces=ns) or e.findtext("a:content", namespaces=ns) or ""
            link_el = e.find("a:link", ns)
            entries.append({
                "title": title,
                "description": _strip_html(desc)[:300],
                "link": link_el.get("href", "") if link_el is not None else "",
            })
    return entries


def _is_fashion_entry(entry: Dict[str, str]) -> bool:
    text = f"{entry.get('title', '')} {entry.get('description', '')}".lower()
    return any(k in text for k in FASHION_KEYWORDS)


async def _fetch_trend_headlines() -> Tuple[List[Dict[str, str]], List[str]]:
    async def fetch_one(name: str, url: str):
        async with httpx.AsyncClient(timeout=12, follow_redirects=True,
                                     headers={"User-Agent": "WardMatch/1.0 (trend digest)"}) as client:
            r = await client.get(url)
            r.raise_for_status()
            return name, r.content

    results = await asyncio.gather(*[fetch_one(n, u) for n, u in TREND_FEEDS],
                                   return_exceptions=True)
    entries: List[Dict[str, str]] = []
    sources: List[str] = []
    for res in results:
        if isinstance(res, BaseException):
            log.warning("trend feed failed: %s", type(res).__name__)
            continue
        name, content = res
        parsed = [e for e in _parse_feed_bytes(content) if _is_fashion_entry(e)]
        if parsed:
            sources.append(name)
            entries.extend(parsed[:15])
    seen, unique = set(), []
    for e in entries:
        key = e["title"].lower()
        if key not in seen:
            seen.add(key)
            unique.append(e)
    return unique[:40], sources


def _normalize_brief(data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    themes = []
    for t in data.get("themes", []) or []:
        if isinstance(t, dict) and str(t.get("name", "")).strip():
            themes.append({"name": str(t["name"]).strip()[:80],
                           "description": str(t.get("description", "")).strip()[:300]})
    themes = themes[:6]
    colors = []
    for c in data.get("colors", []) or []:
        if isinstance(c, dict):
            hexv = str(c.get("hex", "")).strip()
            if re.fullmatch(r"#[0-9a-fA-F]{6}", hexv):
                colors.append({"name": str(c.get("name", "")).strip()[:40] or hexv, "hex": hexv})
    colors = colors[:8]
    silhouettes = [str(x).strip()[:80] for x in (data.get("silhouettes") or []) if str(x).strip()][:6]
    notes = [str(x).strip()[:200] for x in (data.get("styling_notes") or []) if str(x).strip()][:5]
    if not themes and not colors:
        return None
    return {
        "season": str(data.get("season", "")).strip()[:60],
        "headline": str(data.get("headline", "")).strip()[:140] or "What's trending now",
        "themes": themes,
        "colors": colors,
        "silhouettes": silhouettes,
        "styling_notes": notes,
    }


def _parse_brief_json(raw: str, sources: List[str]) -> Optional[Dict[str, Any]]:
    try:
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", (raw or "").strip(), flags=re.MULTILINE)
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start == -1 or end <= start:
            return None
        brief = _normalize_brief(json.loads(cleaned[start:end + 1]))
    except Exception:
        return None
    if brief:
        brief["source"] = "rss+ai"
        brief["sources"] = sources
    return brief


DISTILL_PROMPT = (
    "These are the latest headlines and snippets from top fashion publications this week:\n"
    "{headlines}\n\n"
    "Distill them into a concise trend brief for someone planning outfits right now. "
    "Reply with valid JSON only, no markdown, in this exact shape:\n"
    '{{"season": "<current season context e.g. Fall 2026>",'
    ' "headline": "<one catchy sentence summarizing the mood of the moment>",'
    ' "themes": [{{"name": "<2-4 word trend name>", "description": "<1-2 sentences>"}}],'
    ' "colors": [{{"name": "<color name>", "hex": "<#RRGGBB>"}}],'
    ' "silhouettes": ["<silhouette or garment trend>"],'
    ' "styling_notes": ["<specific actionable styling tip grounded in these trends>"]}}\n'
    "Rules: 4-6 themes, 5-8 colors with valid hex codes, 4-6 silhouettes, 3-5 styling notes. "
    "Only include trends actually supported by the provided headlines; do not invent."
)


async def _distill_brief(api_key: str, headlines: List[Dict[str, str]],
                         sources: List[str]) -> Optional[Dict[str, Any]]:
    text = "\n".join(f"- {h['title']}: {h.get('description', '')}" for h in headlines[:30])
    raw = await _llm_text(
        api_key=api_key, prompt=DISTILL_PROMPT.format(headlines=text), ref_b64s=[],
        model_provider="gemini", model_name="gemini-2.5-flash",
        system="You are a fashion trend analyst. Reply with valid JSON only.",
    )
    if not raw or raw.startswith("I'm having trouble"):
        return None
    return _parse_brief_json(raw, sources)


def _brief_from_headlines(headlines: List[Dict[str, str]], sources: List[str]) -> Dict[str, Any]:
    return {
        "season": "",
        "headline": "This week in fashion",
        "themes": [{"name": h["title"][:70], "description": h.get("description", "")[:200]}
                   for h in headlines[:6]],
        "colors": [],
        "silhouettes": [],
        "styling_notes": [],
        "source": "rss",
        "sources": sources,
    }


AI_TREND_PROMPT = (
    "You cannot browse the internet. From your most recent knowledge of the current fashion "
    "cycle, produce a trend brief for someone planning outfits right now. Reply with valid JSON "
    'only, no markdown, in this exact shape: {"season": "...", "headline": "...", '
    '"themes": [{"name": "...", "description": "..."}], "colors": [{"name": "...", "hex": "#RRGGBB"}], '
    '"silhouettes": ["..."], "styling_notes": ["..."]}. '
    "4-6 themes, 5-8 colors with valid hex codes, 4-6 silhouettes, 3-5 styling notes."
)


async def _ai_knowledge_brief(api_key: str) -> Optional[Dict[str, Any]]:
    raw = await _llm_text(
        api_key=api_key, prompt=AI_TREND_PROMPT, ref_b64s=[],
        model_provider="gemini", model_name="gemini-2.5-flash",
        system="You are a fashion trend analyst. Reply with valid JSON only.",
    )
    if not raw or raw.startswith("I'm having trouble"):
        return None
    brief = _parse_brief_json(raw, [])
    if brief:
        brief["source"] = "ai"
    return brief


def _load_trends_cache() -> Optional[Dict[str, Any]]:
    try:
        data = json.loads(TRENDS_CACHE_PATH.read_text(encoding="utf-8"))
        gen = datetime.fromisoformat(data["generated_at"])
        age_hours = (datetime.now(timezone.utc) - gen).total_seconds() / 3600
        if age_hours < TREND_TTL_HOURS and data.get("brief"):
            return data
    except Exception:
        pass
    return None


def _save_trends_cache(payload: Dict[str, Any]) -> None:
    try:
        TRENDS_CACHE_PATH.write_text(json.dumps(payload), encoding="utf-8")
    except Exception as e:
        log.warning("trends cache write failed: %s", type(e).__name__)


async def get_trend_brief(api_key: Optional[str], refresh: bool = False) -> Dict[str, Any]:
    if not refresh:
        cached = _load_trends_cache()
        if cached:
            brief = dict(cached["brief"])
            brief.setdefault("source", cached.get("source", "rss+ai"))
            brief.setdefault("sources", cached.get("sources", []))
            return {**brief, "generated_at": cached["generated_at"], "from_cache": True}

    headlines, sources = await _fetch_trend_headlines()
    brief: Optional[Dict[str, Any]] = None
    if headlines and api_key:
        try:
            brief = await _distill_brief(api_key, headlines, sources)
        except HTTPException as e:
            if e.status_code in (401, 403):
                raise
            log.warning("trend distill failed: %s", e.detail)
        except Exception as e:
            log.warning("trend distill failed: %s", type(e).__name__)
    if brief is None and headlines:
        brief = _brief_from_headlines(headlines, sources)
    if brief is None and api_key:
        brief = await _ai_knowledge_brief(api_key)
    if brief is None:
        raise HTTPException(503, "Could not load trends right now. Check your connection, or add an API key in Settings.")

    payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "source": brief.get("source", "rss"),
        "sources": brief.get("sources", []),
        "brief": brief,
    }
    _save_trends_cache(payload)
    return {**brief, "generated_at": payload["generated_at"], "from_cache": False}


PICK_PROMPT = (
    "You are styling a real outfit from a real wardrobe. Pick the single best coherent "
    "combination of items (3-6 pieces: a top or dress, a bottom if needed, shoes, and "
    "optionally outerwear/accessory).\n\n"
    "Occasion: {occasion}\n"
    "{style_note}"
    "{trend_context}"
    "\nWardrobe (one item per line):\n{manifest}\n\n"
    "Rules:\n"
    "- Use only ids from the wardrobe list.\n"
    "- Choose exactly one top OR one dress. If a top is chosen and bottoms exist, pick one bottom. "
    "If the dress needs a bottom (kurti/tunic style), pick one bottom. Other dresses may have one bottom or none.\n"
    "- Prefer shoes that fit the occasion; add outerwear or one accessory only if they elevate the look.\n"
    "- Coordinate colors and honor the trend direction when given.\n"
    'Reply with valid JSON only: {{"item_ids": ["..."], "why": "<1 sentence>"}}'
)


async def _llm_pick_items(api_key: str, items: List[Dict[str, Any]], brief: Dict[str, Any],
                          occasion: str, style_note: Optional[str]) -> Optional[List[Dict[str, Any]]]:
    manifest = "\n".join(
        f"- id={i['id']} | {i['category']} | color: {i.get('color', 'unknown')} | "
        f"tags: {', '.join(i.get('tags') or [])}"
        + (" | needs a bottom" if i.get("needs_bottom") else "")
        for i in items
    )
    trend_context = ""
    if brief:
        trend_context = (
            f"\nCurrent trend brief (season: {brief.get('season', 'n/a')}): {brief.get('headline', '')}\n"
            f"Themes: {json.dumps([t.get('name') for t in brief.get('themes', [])])}\n"
            f"Trending colors: {json.dumps(brief.get('colors', []))}\n"
            f"Silhouettes: {json.dumps(brief.get('silhouettes', []))}\n"
            f"Styling notes: {json.dumps(brief.get('styling_notes', []))}\n"
            "Weave the trends in naturally — the outfit should feel current but wearable.\n"
        )
    prompt = PICK_PROMPT.format(
        occasion=occasion or "casual everyday",
        style_note=f"Extra style note: {style_note}\n" if style_note else "",
        trend_context=trend_context,
        manifest=manifest,
    )
    raw = await _llm_text(
        api_key=api_key, prompt=prompt, ref_b64s=[],
        model_provider="gemini", model_name="gemini-2.5-flash",
        system="You are a world-class fashion stylist. Reply with valid JSON only.",
    )
    if not raw or raw.startswith("I'm having trouble"):
        return None
    try:
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw.strip(), flags=re.MULTILINE)
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start == -1 or end <= start:
            return None
        picked_ids = json.loads(cleaned[start:end + 1]).get("item_ids", [])
    except Exception:
        return None
    if not isinstance(picked_ids, list):
        return None
    valid_ids = {i["id"] for i in items}
    picked = [x for x in picked_ids if isinstance(x, str) and x in valid_ids]
    by_id = {i["id"]: i for i in items}
    chosen = [by_id[x] for x in dict.fromkeys(picked)]
    if not valid_outfit(chosen):
        return None
    return chosen


def valid_outfit(chosen: List[dict]) -> bool:
    if not chosen or len(chosen) > 6:
        return False
    tops = [i for i in chosen if i["category"] == "tops"]
    dresses = [i for i in chosen if i["category"] == "dresses"]
    bottoms = [i for i in chosen if i["category"] == "bottoms"]
    if len(tops) + len(dresses) != 1:
        return False
    needs = bool(tops) or bool(dresses and dresses[0].get("needs_bottom"))
    return len(bottoms) == 1 or (not needs and not bottoms)



@api.post("/ai/trends")
async def trends(body: TrendsIn):
    return await get_trend_brief(body.api_key, body.refresh)


@api.post("/ai/generate-outfit")
async def generate_outfit(body: GenerateOutfitIn):
    items = body.items
    if not items:
        raise HTTPException(400, "Add wardrobe items to generate an outfit.")
    brief: Optional[Dict[str, Any]] = None
    if body.trend_aware:
        try:
            brief = await get_trend_brief(body.api_key, refresh=False)
        except HTTPException as e:
            if e.status_code in (401, 403):
                raise
            log.warning("trends unavailable, styling without them: %s", e.detail)
        except Exception as e:
            log.warning("trends unavailable, styling without them: %s", type(e).__name__)
    chosen: Optional[List[dict]] = None
    if items:
        try:
            chosen = await _llm_pick_items(body.api_key, items, brief or {}, body.occasion, body.style_note)
        except HTTPException:
            raise
    if not chosen:
        raise HTTPException(422, "Could not select a complete outfit. Add a top and bottom or a complete dress, then retry or use local matching.")
    summary = ", ".join([f"{i['color']} {i['category']}" for i in chosen])
    trend_line = ""
    if brief:
        trend_line = (
            f" Current trends to reference: {brief.get('headline', '')} "
            f"(themes: {', '.join(t.get('name', '') for t in brief.get('themes', [])[:4])})."
        )
    rationale = await _llm_text(
        api_key=body.api_key,
        prompt=(
            f"I'm building an outfit for {body.occasion}. The pieces are: {summary}. "
            f"{('Extra style note: ' + body.style_note) if body.style_note else ''}{trend_line} "
            "Write a short, magazine-style 2-sentence stylist rationale for this look. "
            "Be evocative but specific."
        ),
        ref_b64s=[], model_provider="anthropic", model_name="claude-sonnet-4-6",
        system="You are a world-class AI fashion stylist.",
    )
    flatlay_b64 = await _emergent_image_edit(
        api_key=body.api_key,
        prompt=(
            "Create a single editorial flat-lay photograph composing these clothing items "
            "neatly arranged on a soft cream background (#F4F1EA). High-end fashion magazine "
            "style, top-down view, soft shadows, balanced negative space. Do not add new items. "
            "Use only the garments shown. Return a single image."
        ),
        ref_b64s=[_shrink_b64(i["image_b64"], 600) for i in chosen],
    )
    if not flatlay_b64:
        raise HTTPException(502, "The outfit preview could not be generated. Use local outfits or retry later.")
    return {
        "item_ids": [i["id"] for i in chosen],
        "occasion": body.occasion,
        "rationale": rationale,
        "flatlay_b64": flatlay_b64 or "",
        "items": chosen,
        "trend_aware": bool(body.trend_aware and brief),
        "trend_headline": (brief or {}).get("headline", ""),
    }


@api.post("/ai/tryon")
async def tryon(body: TryOnIn):
    items = body.items
    if not valid_outfit(items):
        raise HTTPException(422, "This look is incomplete. Create a complete outfit before trying it on.")
    refs = [_shrink_b64(i["image_b64"], 600) for i in items]
    if body.selfie_b64:
        refs = [_shrink_b64(body.selfie_b64, 900)] + refs
        prompt = "Generate a photorealistic full-body try-on image of the person in the first image wearing the outfit composed of the following garments. Keep the person's face, hair, and skin tone identical. Studio lighting, soft cream backdrop, fashion editorial style."
    else:
        prompt = "Generate a photorealistic full-body fashion editorial photo of a model wearing the outfit composed of the following garments. Studio lighting, soft cream backdrop, magazine style. Do not change the garments."
    tryon_b64 = await _emergent_image_edit(body.api_key, prompt, refs)
    if not tryon_b64:
        raise HTTPException(500, "Could not generate try-on image.")
    return {"tryon_b64": tryon_b64}


@api.post("/ai/chat")
async def stylist_chat(body: ChatIn):
    provider, model_name = MODEL_MAP.get(body.model or "claude", MODEL_MAP["claude"])
    history_text = "\n".join([f"User: {h.get('user_text', '')}\nStylist: {h.get('ai_text', '')}" for h in body.history[-6:]])
    full_prompt = (history_text + "\n\nUser: " + body.message) if history_text else body.message
    refs = [_shrink_b64(body.image_b64, 900)] if body.image_b64 else []
    reply = await _llm_text(api_key=body.api_key, prompt=full_prompt, ref_b64s=refs,
        model_provider=provider, model_name=model_name, system=STYLIST_SYSTEM)
    return {"ai_text": reply}


@api.post("/ai/color-analysis")
async def color_analysis(body: ColorAnalysisIn):
    shrunk = _shrink_b64(body.selfie_b64, 800)
    prompt = (
        "Analyze the person's complexion, hair, and eye color in this photo to determine their "
        "personal color season (Spring / Summer / Autumn / Winter). Then return your answer in "
        "this exact format:\nseason: <season>\ndescription: <one-sentence elegant description of their palette>\n"
        "best_colors: <comma separated list of exactly 6 hex codes that flatter them, e.g. #A65D47, #1A1A1A>\n"
        "avoid_colors: <comma separated list of exactly 4 hex codes to avoid>"
    )
    raw = await _llm_text(api_key=body.api_key, prompt=prompt, ref_b64s=[shrunk],
        model_provider="anthropic", model_name="claude-sonnet-4-6",
        system="You are a world-class AI fashion stylist.")
    parsed: Dict[str, Any] = {"season": "", "description": "", "best_colors": [], "avoid_colors": []}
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
    valid_hex = lambda c: bool(re.fullmatch(r"#[0-9a-fA-F]{6}", c))
    if (not parsed["season"] or not parsed["description"]
            or len(parsed["best_colors"]) != 6 or len(parsed["avoid_colors"]) != 4
            or not all(valid_hex(c) for c in parsed["best_colors"] + parsed["avoid_colors"])):
        raise HTTPException(502, "The analysis was incomplete. Try a clearer photo; no result has been saved.")
    return parsed


@api.post("/ai/test-key")
async def test_key(body: TestKeyIn):
    provider, model_name = MODEL_MAP.get(body.model or "claude", MODEL_MAP["claude"])
    try:
        result = await _emergent_chat(body.api_key, provider, model_name,
                                      "You are a connectivity test.", "Reply with exactly: OK", [])
        return {"ok": True, "message": result["text"][:200]}
    except HTTPException:
        raise
    except Exception as e:
        log.error("test key failed: %s", type(e).__name__)
        raise HTTPException(502, "Could not reach the AI provider. Check your network and key.")


MOCK_PRODUCTS = [
    {"id": "p1", "brand": "Toteme", "name": "Tailored Wool Trousers", "price": 410, "category": "bottoms", "image_url": "https://images.unsplash.com/photo-1594633312681-425c7b97ccd1?w=600&q=80"},
    {"id": "p2", "brand": "The Row", "name": "Cashmere Crewneck", "price": 690, "category": "tops", "image_url": "https://images.unsplash.com/photo-1620799140408-edc6dcb6d633?w=600&q=80"},
    {"id": "p3", "brand": "Jacquemus", "name": "Linen Midi Dress", "price": 540, "category": "dresses", "image_url": "https://images.unsplash.com/photo-1572804013309-59a88b7e92f1?w=600&q=80"},
    {"id": "p4", "brand": "Khaite", "name": "Leather Trench Coat", "price": 2200, "category": "outerwear", "image_url": "https://images.unsplash.com/photo-1539109136881-3be0616acf4b?w=600&q=80"},
    {"id": "p5", "brand": "Manolo Blahnik", "name": "Classic Pumps", "price": 745, "category": "shoes", "image_url": "https://images.unsplash.com/photo-1543163521-1bf539c55dd2?w=600&q=80"},
    {"id": "p6", "brand": "Bottega Veneta", "name": "Knit Crossbody", "price": 1850, "category": "accessories", "image_url": "https://images.unsplash.com/photo-1591561954557-26941169b49e?w=600&q=80"},
    {"id": "p7", "brand": "Lemaire", "name": "Croissant Bag", "price": 1480, "category": "accessories", "image_url": "https://images.unsplash.com/photo-1584917865442-de89df76afd3?w=600&q=80"},
    {"id": "p8", "brand": "Studio Nicholson", "name": "Wide-Leg Denim", "price": 295, "category": "bottoms", "image_url": "https://images.unsplash.com/photo-1542272604-787c3835535d?w=600&q=80"},
    {"id": "p9", "brand": "Acne Studios", "name": "Wool Overcoat", "price": 1100, "category": "outerwear", "image_url": "https://images.unsplash.com/photo-1591047139829-d91aecb6caea?w=600&q=80"},
    {"id": "p10", "brand": "Aeyde", "name": "Sling-Back Loafers", "price": 380, "category": "shoes", "image_url": "https://images.unsplash.com/photo-1582897085656-c636d006a246?w=600&q=80"},
    {"id": "p11", "brand": "Cos", "name": "Silk Blouse", "price": 135, "category": "tops", "image_url": "https://images.unsplash.com/photo-1551489186-cf8726f514f8?w=600&q=80"},
    {"id": "p12", "brand": "Reformation", "name": "Midi Slip Dress", "price": 248, "category": "dresses", "image_url": "https://images.unsplash.com/photo-1469334031218-e382a71b716b?w=600&q=80"},
]


@api.get("/shop/products")
async def shop_products(category: Optional[str] = None):
    if category and category.lower() != "all":
        return [p for p in MOCK_PRODUCTS if p["category"] == category.lower()]
    return MOCK_PRODUCTS


@api.get("/")
async def root():
    return {"app": "WardMatch", "status": "ok"}


app.include_router(api)
app.add_middleware(CORSMiddleware, allow_credentials=True, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8000")))
