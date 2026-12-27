"""Local CLIP zero-shot suggestions. No image uploads, keys or custom training."""
from functools import lru_cache
from pathlib import Path
import json
import os
import threading
import colorsys

import numpy as np
from PIL import Image, ImageOps

MODEL_ID = "Xenova/clip-vit-base-patch32"
REVISION = "6ef1ebc8b0766a7a8d11b146462c99cdf74dd22d"
CACHE = Path(__file__).parent / ".models" / "clip"
LABELS = {
    "tops": ["t-shirt", "shirt", "blouse", "sweater", "hoodie", "kurta tunic", "embroidered Indian kurti", "short sleeve button-up shirt"],
    "bottoms": ["trousers", "jeans", "shorts", "skirt", "palazzo pants"],
    "dresses": ["dress", "gown", "jumpsuit", "saree", "lehenga outfit"],
    "outerwear": ["jacket", "coat", "blazer", "cardigan", "kimono jacket", "cropped jacket"],
    "shoes": ["shoes", "sneakers", "sandals", "boots"],
    "accessories": ["handbag", "hat", "belt", "scarf", "jewelry"],
    "unknown": ["room without clothing", "person wearing a complete outfit", "unrelated object"],
}
_lock = threading.Lock()


@lru_cache(maxsize=1)
def _model():
    os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
    os.environ.setdefault("HF_HUB_DOWNLOAD_TIMEOUT", "60")
    from huggingface_hub import snapshot_download
    from tokenizers import Tokenizer
    import onnxruntime as ort
    names = ["tokenizer.json", "preprocessor_config.json", "onnx/model_quantized.onnx"]
    if not all((CACHE / name).is_file() for name in names):
        snapshot_download(MODEL_ID, revision=REVISION, allow_patterns=names, local_dir=str(CACHE))
    tokenizer = Tokenizer.from_file(str(CACHE / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=77)
    tokenizer.enable_padding(length=77, pad_id=49407, pad_token="<|endoftext|>")
    labels = [(category, label) for category, values in LABELS.items() for label in values]
    tokens = tokenizer.encode_batch([f"a product photo of {label}" for _, label in labels])
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.enable_cpu_mem_arena = False
    options.enable_mem_pattern = False
    session = ort.InferenceSession(str(CACHE / names[2]), sess_options=options, providers=["CPUExecutionProvider"])
    inputs = {"input_ids": np.asarray([t.ids for t in tokens], dtype=np.int64),
              "attention_mask": np.asarray([t.attention_mask for t in tokens], dtype=np.int64)}
    return session, inputs, labels, json.loads((CACHE / names[1]).read_text())


def dominant_color(image: Image.Image) -> str:
    """Estimate a color from the foreground of the white cleanup preview."""
    pixels = np.asarray(image.convert("RGB").resize((160, 160))).reshape(-1, 3)
    pixels = pixels[np.min(pixels, axis=1) < 242]
    if len(pixels) == 0:
        return "white"
    # Quantized mode avoids averaging a patterned garment into an unrelated color.
    bins, counts = np.unique(pixels // 32, axis=0, return_counts=True)
    chosen = bins[counts.argmax()]
    rgb = np.median(pixels[np.all(pixels // 32 == chosen, axis=1)], axis=0)
    hue, saturation, value = colorsys.rgb_to_hsv(*(rgb / 255))
    hue *= 360
    if value < .18:
        return "black"
    if saturation < .07:
        return "white" if value > .88 else "gray"
    if 25 <= hue < 65 and saturation < .30 and value > .75:
        return "cream"
    if hue < 15 or hue >= 335:
        return "pink" if value > .70 and saturation < .55 else "red"
    if 32 <= hue < 60 and saturation > .5 and .45 < value < .8:
        return "mustard"
    if hue < 45:
        return "brown" if value < .65 else "orange"
    if hue < 70:
        return "yellow"
    if hue < 165:
        return "green"
    if hue < 195:
        return "teal"
    if hue < 255:
        return "navy blue" if value < .50 else "light blue" if saturation < .35 else "blue"
    return "purple" if hue < 315 else "pink"


def rank_prediction(logits: np.ndarray, labels: list[tuple[str, str]]) -> dict:
    scores = np.asarray(logits).reshape(-1)
    # Max per category avoids favoring categories merely because they have more prompts.
    categories = list(LABELS)
    grouped = np.asarray([max(scores[i] for i, pair in enumerate(labels) if pair[0] == c) for c in categories])
    probabilities = np.exp(grouped - grouped.max())
    probabilities /= probabilities.sum()
    order = np.argsort(probabilities)[::-1]
    category = categories[int(order[0])]
    score = float(probabilities[order[0]])
    uncertain = category == "unknown" or score < .45 or score - float(probabilities[order[1]]) < .15
    subtype = labels[int(np.argmax(scores))][1]
    return {"category": None if category == "unknown" else category,
            "tags": [] if category == "unknown" else [subtype],
            "needs_bottom": category in ("tops", "outerwear"),
            "confidence": round(score, 3), "needs_review": uncertain,
            # Best name within each category, for when the person picks a different one.
            "guesses": {c: labels[max((i for i, pair in enumerate(labels) if pair[0] == c), key=lambda i: scores[i])][1]
                        for c in categories if c != "unknown"},
            "scores": {c: round(float(p), 3) for c, p in zip(categories, probabilities)}}


def _views(image: Image.Image) -> list[Image.Image]:
    """The photo, the garment close up, and with a margin, each also mirrored.

    One framing alone can flip a close call: a skirt was read as a sweater only
    because of how much white surrounded it.
    """
    image = ImageOps.exif_transpose(image).convert("RGB")
    image.thumbnail((700, 700))
    ys, xs = np.nonzero(np.asarray(image).min(axis=2) < 235)
    if len(xs) < 50:
        return [image]
    close = image.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    framed = ImageOps.expand(close, int(max(close.size) * .12), "white")
    views = [image, close, framed]
    return views + [ImageOps.mirror(view) for view in views]


def _score(image: Image.Image) -> tuple[np.ndarray, list[tuple[str, str]]]:
    with _lock:
        session, tokens, labels, config = _model()
        mean, std = (np.asarray(config[key], dtype=np.float32) for key in ("image_mean", "image_std"))
        # Pad to square before CLIP's center crop so long garments remain visible.
        batch = [((np.asarray(ImageOps.pad(view, (224, 224), method=Image.Resampling.BICUBIC, color="white"), dtype=np.float32)
                   * config["rescale_factor"] - mean) / std).transpose(2, 0, 1) for view in _views(image)]
        feeds = {**tokens, "pixel_values": np.stack(batch).astype(np.float32)}
        feeds = {spec.name: feeds[spec.name] for spec in session.get_inputs()}
        outputs = dict(zip([out.name for out in session.get_outputs()], session.run(None, feeds)))
        return outputs["logits_per_image"].mean(axis=0), labels


def classify_clothing(image: Image.Image) -> dict:
    result = rank_prediction(*_score(image))
    result["color"] = dominant_color(image)
    return result


_FAMILY = {"tops": "upper", "dresses": "upper", "outerwear": "upper"}


def is_different_garment(result: dict, expected: str) -> bool:
    """True when a generated photo clearly shows another kind of garment.

    Tops, dresses and outerwear overlap (a kurti can be either), so only a
    change between families counts, e.g. a skirt that grew sleeves.
    """
    scores = result["scores"]
    family = lambda c: _FAMILY.get(c, c)
    same = sum(v for c, v in scores.items() if family(c) == family(expected))
    other = max((v for c, v in scores.items() if family(c) != family(expected) and c != "unknown"), default=0)
    return other > .4 and same < .3
