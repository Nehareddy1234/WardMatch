"""Offline helpers around AI enhancement: exposure repair and colour fidelity."""
from __future__ import annotations

import base64
import io

import cv2
import numpy as np
from PIL import Image

MIN_PIXELS = 500


def _decode(b64: str) -> np.ndarray:
    return np.asarray(Image.open(io.BytesIO(base64.b64decode(b64, validate=True))).convert("RGB"))


def _encode(rgb: np.ndarray) -> str:
    out = io.BytesIO()
    Image.fromarray(rgb).save(out, format="PNG")
    return base64.b64encode(out.getvalue()).decode("ascii")


def _lab(rgb: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(rgb.astype(np.float32) / 255, cv2.COLOR_RGB2Lab)


def _rgb(lab: np.ndarray) -> np.ndarray:
    rgb = cv2.cvtColor(lab.astype(np.float32), cv2.COLOR_Lab2RGB)
    return np.clip(rgb * 255 + 0.5, 0, 255).astype(np.uint8)


def _garment_weight(rgb: np.ndarray, backdrop_level: int = 236) -> np.ndarray:
    """0 on the white backdrop, 1 on the garment, soft at its edge.

    Only near-white connected to the border is backdrop, so white fabric or
    embroidery inside the garment still counts as garment.
    """
    near_white = (rgb.min(axis=2) > backdrop_level).astype(np.uint8)
    _, labels = cv2.connectedComponents(near_white)
    border = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    backdrop = np.isin(labels, border[border != 0])
    return cv2.GaussianBlur((~backdrop).astype(np.float32), (0, 0), 1.5) * ~backdrop


def match_colors(result_b64: str, source_b64: str) -> str:
    """Pull an AI result's garment colour back to the real garment's colour.

    Shifts the median colour only, by a bounded amount: patterns and shading
    stay as generated, and a badly wrong garment is not disguised.
    """
    result, source = _decode(result_b64), _decode(source_b64)
    weight, source_weight = _garment_weight(result), _garment_weight(source)
    inside, source_inside = weight > 0.9, source_weight > 0.9
    if inside.sum() < MIN_PIXELS or source_inside.sum() < MIN_PIXELS:
        return result_b64
    lab = _lab(result)
    shift = np.median(_lab(source)[source_inside], axis=0) - np.median(lab[inside], axis=0)
    shift = np.clip(shift, [-8, -14, -14], [8, 14, 14])
    return _encode(_rgb(lab + weight[..., None] * shift))


def white_backdrop(image_b64: str) -> str:
    """AI pictures often come back on off-white, which shows as a box in the closet."""
    rgb = _decode(image_b64)
    border = np.concatenate([rgb[:8].reshape(-1, 3), rgb[-8:].reshape(-1, 3), rgb[:, :8].reshape(-1, 3), rgb[:, -8:].reshape(-1, 3)])
    tone = np.percentile(border, 20, axis=0)
    if tone.min() < 215 or tone.min() >= 254:  # not a plain light backdrop, or already white
        return image_b64
    return _encode(np.clip(rgb * (255 / tone) + .5, 0, 255).astype(np.uint8))


def fix_lighting(image_b64: str) -> str:
    """Brighten and sharpen a dull cut-out without changing its hue. Fully offline."""
    rgb = _decode(image_b64)
    weight = _garment_weight(rgb)
    inside = weight > 0.9
    if inside.sum() < MIN_PIXELS:
        return image_b64
    lab = _lab(rgb)
    light = lab[..., 0]
    # Bounded gain: a black shirt must stay black, not become grey.
    gain = float(np.clip(88 / max(np.percentile(light[inside], 95), 1), 1.0, 1.18))
    # Lift midtones too: white embroidery can hide that the fabric itself is dull.
    midtones = 6 * np.sin(np.pi * np.clip(light, 0, 100) / 100) * np.clip((light - 25) / 25, 0, 1)
    lifted = np.minimum(light * gain + midtones, np.maximum(light, 97))
    detail = lifted - cv2.GaussianBlur(lifted, (0, 0), 2)
    lab[..., 0] = light + weight * (np.clip(lifted + 0.5 * detail, 0, 100) - light)
    lab[..., 1:] *= (1 + weight * (gain - 1))[..., None]
    return _encode(_rgb(lab))


def rotate_photo(image_b64: str, degrees: float) -> str:
    """Turn a finished white-background photo (positive = clockwise), keeping it centred and the same size."""
    source = Image.fromarray(_decode(image_b64))
    side = max(source.size)
    turned = source.rotate(-degrees, Image.Resampling.BICUBIC, expand=True, fillcolor="white")
    pixels = np.asarray(turned)
    ys, xs = np.nonzero(pixels.min(axis=2) < 225)  # garment, not its faint shadow
    if not len(xs):
        return image_b64
    margin = round(.03 * side)  # keep the soft shadow
    left, top = int(xs.min()) - margin, int(ys.min()) - margin
    full = Image.new("RGB", (int(xs.max()) + margin + 1 - left, int(ys.max()) + margin + 1 - top), "white")
    full.paste(turned, (-left, -top))
    canvas = Image.new("RGB", source.size, "white")
    scale = min(.94 * source.width / full.width, .94 * source.height / full.height, 1.0)
    full = full.resize((round(full.width * scale), round(full.height * scale)), Image.Resampling.LANCZOS)
    canvas.paste(full, ((source.width - full.width) // 2, (source.height - full.height) // 2))
    return _encode(np.asarray(canvas))


def _blur_inside(values: np.ndarray, weight: np.ndarray, sigma: float) -> np.ndarray:
    """Gaussian blur that ignores the white backdrop. Works small for wide blurs."""
    height, width = values.shape
    step = max(1, int(sigma // 4))
    size = (max(1, width // step), max(1, height // step))
    total = cv2.resize(values * weight, size, interpolation=cv2.INTER_AREA)
    mass = cv2.resize(weight, size, interpolation=cv2.INTER_AREA)
    total, mass = (cv2.GaussianBlur(part, (0, 0), sigma / step) for part in (total, mass))
    return cv2.resize(total / np.maximum(mass, 1e-3), (width, height), interpolation=cv2.INTER_LINEAR)


def soften_creases(image_b64: str, strength: float = 0.8) -> str:
    """Even out crease shading on the real photo. Offline; no pixel is moved or invented.

    A crease is a change in brightness wider than the weave and narrower than the
    garment, with soft sides and no change in colour. Only that is reduced: weave,
    lace and seams are finer, and prints change colour or have crisp edges.
    """
    rgb = _decode(image_b64)
    weight = _garment_weight(rgb, 212)  # leave the soft drop shadow alone
    inside = weight > 0.9
    if inside.sum() < MIN_PIXELS:
        return image_b64
    unit = max(rgb.shape[:2]) / 1600
    lab = _lab(rgb)
    solid = inside.astype(np.float32)
    light = np.log(np.maximum(lab[..., 0], 4))
    fine = _blur_inside(light, solid, 3 * unit)
    creases = fine - _blur_inside(light, solid, 45 * unit)
    shading = _blur_inside(light, solid, 45 * unit) - _blur_inside(light, solid, 220 * unit)
    pattern = np.zeros_like(light)
    for window in (25, 70):
        for channel in (lab[..., 1], lab[..., 2]):
            local = channel - _blur_inside(channel, solid, window * unit)
            pattern = np.maximum(pattern, _blur_inside(local ** 2, solid, .6 * window * unit))
    plain = 1 / (1 + (np.sqrt(np.maximum(pattern, 0)) / 5) ** 4)
    # Crisp steps in brightness (black and white prints) are design, not creases.
    smooth = _blur_inside(lab[..., 0], solid, 1.5 * unit)
    step = np.hypot(cv2.Sobel(smooth, cv2.CV_32F, 1, 0), cv2.Sobel(smooth, cv2.CV_32F, 0, 1)) / 8 * unit
    print_edges = _blur_inside((step > 4).astype(np.float32), solid, 40 * unit)
    plain *= 1 / (1 + (print_edges / .025) ** 2)
    change = -strength * plain * (np.clip(creases, -.45, .45) + .5 * np.clip(shading, -.3, .3))
    # Fade out at the outline, where the backdrop would bleed in.
    edge = np.clip(cv2.distanceTransform(inside.astype(np.uint8), cv2.DIST_L2, 5) / (8 * unit), 0, 1)
    lab *= np.exp(change * edge * weight)[..., None]
    return _encode(_rgb(lab))


def enhance_real(image_b64: str) -> str:
    """The default Enhance: the same garment with softer creases, a little lighter and crisper.

    Colour is what people compare first, so hue and saturation are left alone and
    the lift is small. "Fix lighting" is the stronger, separate choice.
    """
    rgb = _decode(soften_creases(image_b64))
    weight = _garment_weight(rgb, 212)
    inside = weight > 0.9
    if inside.sum() < MIN_PIXELS:
        return image_b64
    lab = _lab(rgb)
    light = lab[..., 0]
    gain = float(np.clip(85 / max(np.percentile(light[inside], 95), 1), 1.0, 1.05))
    detail = light - _blur_inside(light, inside.astype(np.float32), 2)
    lab[..., 0] = np.clip(light + weight * (light * (gain - 1) + .3 * detail), 0, 100)
    return _encode(_rgb(lab))
