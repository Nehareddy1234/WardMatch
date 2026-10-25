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
            "confidence": round(score, 3), "needs_review": uncertain}


def classify_clothing(image: Image.Image) -> dict:
    with _lock:
        session, tokens, labels, config = _model()
        # Pad to square before CLIP's center crop so long garments remain visible.
        square = ImageOps.pad(ImageOps.exif_transpose(image).convert("RGB"), (224, 224),
                              method=Image.Resampling.BICUBIC, color="white")
        pixels = np.asarray(square, dtype=np.float32) * config["rescale_factor"]
        pixels = (pixels - np.asarray(config["image_mean"], dtype=np.float32)) / np.asarray(config["image_std"], dtype=np.float32)
        feeds = {**tokens, "pixel_values": pixels.transpose(2, 0, 1)[None].astype(np.float32)}
        feeds = {spec.name: feeds[spec.name] for spec in session.get_inputs()}
        outputs = dict(zip([out.name for out in session.get_outputs()], session.run(None, feeds)))
        result = rank_prediction(outputs["logits_per_image"], labels)
        result["color"] = dominant_color(image)
        return result
