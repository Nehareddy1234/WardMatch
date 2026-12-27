"""Transparent garment cutouts, measured so they can be placed on a mannequin."""
from __future__ import annotations

import base64
import io

import numpy as np
from PIL import Image, ImageOps

from product_photo import _axis_x, _segment

MAX_SIDE = 900


def _run_width(row: np.ndarray, axis: int) -> int:
    """Width of the unbroken cloth crossing the axis, so hanging sleeves are not counted."""
    if not row[axis]:
        return 0
    gaps = np.flatnonzero(~row)
    left, right = gaps[gaps < axis], gaps[gaps > axis]
    return int((right[0] if right.size else row.size) - (left[-1] + 1 if left.size else 0))


def measure(mask: np.ndarray) -> dict[str, float]:
    """Proportions as fractions of the trimmed picture's width."""
    h, w = mask.shape
    axis = int(np.clip(round(_axis_x(mask)), 0, w - 1))

    def width(start: float, stop: float, quantile: float) -> float:
        found = [n for y in range(int(h * start), max(int(h * start) + 1, int(h * stop)))
                 if (n := _run_width(mask[y], axis))]
        return float(np.quantile(found, quantile)) / w if found else 1.0

    top = np.flatnonzero(mask[int(h * .02):max(int(h * .02) + 1, int(h * .08))].any(axis=0))
    return {
        "axis": axis / w,
        "body": width(.35, .8, .25),
        # The narrow part above a flared skirt: what has to match the mannequin on a dress.
        "bodice": width(.15, .5, .1),
        # Trousers split into legs below, so the waistband has its own measure and centre.
        "waist": float(top[-1] - top[0] + 1) / w if top.size else 1.0,
        "waist_axis": float(top[0] + top[-1]) / 2 / w if top.size else .5,
    }


def _from_white(image: Image.Image) -> Image.Image | None:
    """Fast cutout for photos already cleaned onto white, or None when unsure.

    Backdrop is white plus the soft grey shadow, reached from the border. White or
    pale grey cloth could be mistaken for it, so those photos go to the model.
    """
    import cv2
    rgb = np.asarray(image.convert("RGB"))
    border = np.concatenate([rgb[:3].reshape(-1, 3), rgb[-3:].reshape(-1, 3), rgb[:, :3].reshape(-1, 3), rgb[:, -3:].reshape(-1, 3)])
    if (border.min(axis=1) > 245).mean() < .98:
        return None
    low, chroma = rgb.min(axis=2), np.ptp(rgb.astype(np.int16), axis=2)
    pale = ((low > 246) | ((low > 190) & (chroma < 9))).astype(np.uint8)
    _, labels = cv2.connectedComponents(pale)
    edge = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    cloth = (~np.isin(labels, edge[edge != 0])).astype(np.uint8)
    cloth = cv2.morphologyEx(cloth, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    inside = cv2.erode(cloth, np.ones((5, 5), np.uint8)) > 0
    # Just inside its outline the cloth must differ clearly from white, or the edge is a guess.
    rim = inside & (cv2.erode(cloth, np.ones((15, 15), np.uint8)) == 0)
    if rim.sum() < 200 or ((low[rim] < 190) | (chroma[rim] > 14)).mean() < .85:
        return None
    alpha = cv2.GaussianBlur(cv2.erode(cloth, np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), .8)
    # Edge pixels are blended with white: take their colour from the cloth beside them.
    weight = cv2.GaussianBlur(inside.astype(np.float32), (0, 0), 2)
    near = cv2.GaussianBlur(rgb * inside[..., None].astype(np.float32), (0, 0), 2) / np.maximum(weight, 1e-4)[..., None]
    color = np.where((~inside & (weight > .01))[..., None], near, rgb)
    return Image.fromarray(np.dstack([color, alpha * 255]).clip(0, 255).astype(np.uint8))


def make_cutout(image_b64: str, model: str = "isnet-general-use", enhance: bool = False) -> dict:
    if enhance:
        from photo_enhance import enhance_real
        image_b64 = enhance_real(image_b64)
    source = Image.open(io.BytesIO(base64.b64decode(image_b64, validate=True)))
    if source.width * source.height > 40_000_000:
        raise ValueError("Image dimensions too large")
    image = ImageOps.exif_transpose(source)
    image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
    alpha = np.asarray(image.convert("RGBA"))[..., 3]
    # A photo that is already transparent carries a better mask than a new guess.
    if (alpha < 10).mean() > .05:
        rgba = np.array(image.convert("RGBA"))
    else:
        rgba = np.array(_from_white(image) or _segment(image.convert("RGB"), model))
    # A pair of shoes is two pieces, so only specks are dropped, not smaller parts.
    rgba[..., 3] = _keep_parts(rgba[..., 3])
    ys, xs = np.nonzero(rgba[..., 3] > 40)
    if ys.size < .01 * rgba[..., 3].size:
        raise ValueError("No garment found")
    rgba = rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    out = io.BytesIO()
    Image.fromarray(rgba).save(out, format="PNG")
    return {"image_b64": base64.b64encode(out.getvalue()).decode("ascii"),
            "fit": {"ratio": rgba.shape[1] / rgba.shape[0], **measure(rgba[..., 3] > 127)}}


def _keep_parts(alpha: np.ndarray) -> np.ndarray:
    import cv2
    count, labels, stats, _ = cv2.connectedComponentsWithStats((alpha > 40).astype(np.uint8), connectivity=8)
    if count < 2:
        return alpha
    areas = stats[1:, cv2.CC_STAT_AREA]
    keep = 1 + np.flatnonzero(areas >= .15 * areas.max())
    return np.where(np.isin(labels, keep), alpha, 0).astype(np.uint8)
