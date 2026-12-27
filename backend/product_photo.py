"""Local garment matting, conservative alignment and marketplace compositing.

Run: python product_photo.py INPUT OUTPUT [--jpeg] [--shadow]
Perspective rectification requires four coplanar reference corners: a garment
silhouette alone does not identify the camera's perspective or hidden fabric.
"""
from __future__ import annotations

import argparse
import importlib
import io
import logging
import math
import os
import shutil
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, Mapping, Protocol

import cv2
import numpy as np
from PIL import Image, ImageCms, ImageFilter, ImageOps, UnidentifiedImageError

LOG = logging.getLogger(__name__)
MODELS = ("isnet-general-use", "birefnet-general", "birefnet-general-lite")
WORKING_MAX_SIDE = 2048
MATTING_MAX_SIDE = 1024
EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff", ".bmp"}
_MODEL_LOCK = threading.Lock()


class WrinkleEditor(Protocol):
    """Opt-in plugin. Must return same-size RGBA; its alpha is never trusted.

    Plugins may alter colors/patterns and may use a remote service. The caller
    explicitly installs/configures one; the default pipeline never loads one.
    """

    def edit(self, garment: Image.Image) -> Image.Image: ...


@dataclass(frozen=True)
class CleanupOptions:
    model: str = "birefnet-general-lite"
    size: int = 1600
    padding: float = 0.08
    feather_px: float = 1.5
    shadow: bool = False
    jpeg: bool = False
    max_tilt: float = 35.0
    rotation_degrees: float | None = None
    review_dir: Path | None = None
    # White means keep/remove respectively, in EXIF-oriented input coordinates.
    mask_path: Path | None = None
    exclude_mask_path: Path | None = None
    # TL, TR, BR, BL on a flat reference plane, never the garment contour.
    perspective_corners: tuple[tuple[float, float], ...] | None = None
    perspective_aspect: float | None = None
    smooth_wrinkles: bool = False
    # Invisible-mannequin presentation: rounded volume shading + soft contact shadow.
    ghost: bool = False
    wrinkle_editor: WrinkleEditor | None = field(default=None, repr=False)

    def validate(self) -> None:
        if self.model not in MODELS:
            raise ValueError(f"Use one of {MODELS}; cloud models are not supported.")
        if self.size < 64 or not 0.02 <= self.padding < 0.4:
            raise ValueError("size must be >=64 and padding between 0.02 and 0.4")
        if not 1 <= self.feather_px <= 2 or not 0 <= self.max_tilt <= 45:
            raise ValueError("feather_px must be 1–2; max_tilt must be 0–45")
        if self.rotation_degrees is not None and (not math.isfinite(self.rotation_degrees) or abs(self.rotation_degrees) > 45):
            raise ValueError("rotation_degrees must be finite and between -45 and 45")
        if self.perspective_aspect is not None and self.perspective_aspect <= 0:
            raise ValueError("perspective_aspect must be positive")


@dataclass(frozen=True)
class CleanupResult:
    status: Literal["ok", "needs_review", "skipped"]
    output_path: Path | None
    mask_area: float = 0.0
    rotation_degrees: float = 0.0
    warnings: tuple[str, ...] = ()


_SESSIONS: dict[str, Any] = {}


def _session(model: str) -> Any:
    """Load each model once per process; reloading cost ~8 s per photo.

    Only the most recently used model stays resident, so switching between
    BiRefNet and ISNet does not hold both in memory.
    """
    if model in _SESSIONS:
        return _SESSIONS[model]
    os.environ.setdefault("U2NET_HOME", str(Path(__file__).parent / ".models"))
    import onnxruntime as ort
    from rembg.sessions import sessions_class
    options = ort.SessionOptions()
    options.intra_op_num_threads = max(1, os.cpu_count() or 1)
    options.inter_op_num_threads = 1
    # Do not retain peak activation buffers between photos.
    options.enable_cpu_mem_arena = False
    options.enable_mem_pattern = False
    session_type = next(cls for cls in sessions_class if cls.name() == model)
    _SESSIONS.clear()
    _SESSIONS[model] = session_type(model, options, providers=["CPUExecutionProvider"])
    return _SESSIONS[model]


def warm_up(model: str = "birefnet-general-lite") -> None:
    """Load the default model ahead of the first upload."""
    if not _rembg_loads():
        with _MODEL_LOCK:
            _direct_mask(Image.new("RGB", (64, 64), "white"), model)
        return
    with _MODEL_LOCK:
        _session(model)


def _pad_square(image: Image.Image) -> tuple[Image.Image, tuple[int, int, int, int]]:
    """Extend tall/wide photos to a square; returns the original's box inside it.

    The model squeezes its input to a square. A 9:20 phone photo was distorted
    enough to lose cuffs, and cloth at the photo's edge had no context around it.
    """
    w, h = image.size
    side = max(w, h)
    if side <= 1.2 * min(w, h):
        return image, (0, 0, w, h)
    x, y = (side - w) // 2, (side - h) // 2
    padded = np.pad(np.asarray(image.convert("RGB")), ((y, side - h - y), (x, side - w - x), (0, 0)), mode="edge")
    return Image.fromarray(padded), (x, y, x + w, y + h)


_DIRECT: dict[str, Any] = {}
_REMBG_BLOCKED = False
_NORMALIZE = {
    "birefnet-general-lite": ((.485, .456, .406), (.229, .224, .225)),
    "isnet-general-use": ((.5, .5, .5), (1., 1., 1.)),
}


def _direct_mask(image: Image.Image, model: str) -> Image.Image:
    """Run the downloaded model with ONNX Runtime only.

    rembg imports numba, whose llvmlite.dll is refused by Windows application
    control on some PCs. The model needs none of that, only its matting step does.
    """
    if model not in _NORMALIZE:
        raise RuntimeError(f"{model} needs rembg, which could not be loaded")
    if model not in _DIRECT:
        import onnxruntime as ort
        home = Path(os.environ.get("U2NET_HOME", str(Path(__file__).parent / ".models")))
        weights = home / f"{model}.onnx"
        if not weights.exists():
            raise RuntimeError(f"Model file missing: {weights}")
        options = ort.SessionOptions()
        options.intra_op_num_threads = max(1, os.cpu_count() or 1)
        options.enable_cpu_mem_arena = False
        options.enable_mem_pattern = False
        _DIRECT.clear()
        _DIRECT[model] = ort.InferenceSession(str(weights), options, providers=["CPUExecutionProvider"])
    session = _DIRECT[model]
    mean, std = _NORMALIZE[model]
    pixels = np.asarray(image.convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS), np.float32)
    pixels = (pixels / max(float(pixels.max()), 1e-6) - np.float32(mean)) / np.float32(std)
    out = session.run(None, {session.get_inputs()[0].name: pixels.transpose(2, 0, 1)[None]})[0][0, 0]
    if model.startswith("birefnet"):
        out = 1 / (1 + np.exp(-np.clip(out, -60, 60)))
    out = (out - out.min()) / max(float(out.max() - out.min()), 1e-6)
    return Image.fromarray((out * 255).astype(np.uint8)).resize(image.size, Image.Resampling.LANCZOS)


def _edge_cutout(image: Image.Image, mask: Image.Image) -> Image.Image:
    """Soft mask with backdrop colour removed from its edge, without pymatting."""
    rgb = np.asarray(image.convert("RGB"), np.float32)
    alpha = np.asarray(mask, np.float32) / 255
    alpha = np.clip((alpha - .1) / .8, 0, 1)
    # Edge pixels mix cloth with backdrop: take their colour from nearby solid cloth.
    solid = (alpha > .98).astype(np.float32)
    weight = cv2.GaussianBlur(solid, (0, 0), 3)
    near = cv2.GaussianBlur(rgb * solid[..., None], (0, 0), 3) / np.maximum(weight, 1e-4)[..., None]
    edge = (alpha < .98) & (weight > .01)
    rgb[edge] = near[edge]
    return Image.fromarray(np.dstack([rgb, alpha * 255]).clip(0, 255).astype(np.uint8))


def _rembg_loads() -> bool:
    global _REMBG_BLOCKED
    if not _REMBG_BLOCKED:
        try:
            import rembg.bg  # noqa: F401
        except (ImportError, OSError) as exc:
            LOG.warning("rembg cannot load, using the model directly: %s", exc)
            _REMBG_BLOCKED = True
    return not _REMBG_BLOCKED


def _segment(image: Image.Image, model: str) -> Image.Image:
    if not _rembg_loads():
        working = image.convert("RGB")
        working.thumbnail((MATTING_MAX_SIDE, MATTING_MAX_SIDE), Image.Resampling.LANCZOS)
        padded, box = _pad_square(working)
        with _MODEL_LOCK:
            mask = _direct_mask(padded, model).crop(box)
        return _edge_cutout(working, mask).resize(image.size, Image.Resampling.LANCZOS)
    from rembg import remove
    from rembg.bg import alpha_matting_cutout, naive_cutout
    # Closed-form matting allocates sparse matrices proportional to pixel count.
    # A 30 MP phone image previously requested a single 5.58 GiB allocation.
    working = image.convert("RGB")
    working.thumbnail((MATTING_MAX_SIDE, MATTING_MAX_SIDE), Image.Resampling.LANCZOS)
    padded, box = _pad_square(working)
    with _MODEL_LOCK:
        # Padding helps the model find the garment, but its stretched pixels would
        # fray cloth at the photo's border, so edges are refined on the real photo.
        mask = remove(padded, session=_session(model), only_mask=True).convert("L").crop(box)
        try:
            cutout = alpha_matting_cutout(working, mask, 240, 10, 3)
        except (MemoryError, ValueError, np.linalg.LinAlgError):
            LOG.warning("Matting refinement unavailable; using the model's soft alpha")
            cutout = naive_cutout(working, mask)
    return cutout.convert("RGBA").resize(image.size, Image.Resampling.LANCZOS)


def _runs_off_frame(alpha: np.ndarray) -> bool:
    """True when a noticeable length of garment touches the photo's border."""
    solid = alpha > 127
    return max(np.count_nonzero(edge) for edge in (solid[:, :3].any(1), solid[:, -3:].any(1),
               solid[:3].any(0), solid[-3:].any(0))) > .06 * max(solid.shape)


def _read_srgb(path: Path) -> Image.Image:
    with Image.open(path) as source:
        source.load()
        image = ImageOps.exif_transpose(source)
        profile = image.info.get("icc_profile")
        if profile:
            image = ImageCms.profileToProfile(
                image, ImageCms.ImageCmsProfile(io.BytesIO(profile)),
                ImageCms.createProfile("sRGB"), outputMode="RGB",
            )
        else:
            image = image.convert("RGB")  # Untagged input is assumed sRGB.
        return image.copy()


def _read_mask(path: Path, size: tuple[int, int]) -> np.ndarray:
    with Image.open(path) as source:
        mask = np.array(ImageOps.exif_transpose(source).convert("L"))
    if (mask.shape[1], mask.shape[0]) != size:
        raise ValueError("Mask dimensions must match the EXIF-oriented input image")
    return mask


def _largest(mask: np.ndarray) -> np.ndarray:
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    if count < 2:
        return np.zeros_like(mask, dtype=np.uint8)
    return (labels == (1 + np.argmax(stats[1:, cv2.CC_STAT_AREA]))).astype(np.uint8)


def _clean_alpha(alpha: np.ndarray) -> np.ndarray:
    """Small kernels remove fine detached/thin clutter without trimming hems."""
    binary = _largest(alpha >= 128)
    # Scale mildly with source resolution; never use a large garment-eroding kernel.
    radius = max(1, min(3, round(min(alpha.shape) / 1000)))
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * radius + 1,) * 2)
    opened = cv2.morphologyEx(binary, cv2.MORPH_OPEN, kernel)
    closed = _largest(cv2.morphologyEx(opened, cv2.MORPH_CLOSE, kernel))
    # Retain matting at surviving boundaries, rather than binarizing every edge.
    support = cv2.dilate(closed, np.ones((3, 3), np.uint8))
    result = alpha * support
    interior = cv2.erode(closed, kernel).astype(bool)
    # Do not turn fully transparent holes into opaque pixels with undefined RGB.
    result[interior & (alpha > 127)] = 255
    return result.astype(np.uint8)


# Mirror-overlap improvement needed before a garment is turned.
MIN_SYMMETRY_GAIN = .04


def _axis_x(mask: np.ndarray) -> float:
    """Median row midpoint estimates the vertical symmetry axis, not sleeve mass."""
    ys, xs = np.nonzero(mask)
    if not len(xs):
        raise ValueError("Empty garment mask")
    centers = []
    for y in range(int(np.quantile(ys, 0.2)), int(np.quantile(ys, 0.85)) + 1):
        row = np.flatnonzero(mask[y])
        if row.size:
            centers.append((row[0] + row[-1]) / 2)
    return float(np.median(centers)) if centers else float(np.median(xs))


def _rotation_matrix(shape: tuple[int, int], angle: float) -> tuple[np.ndarray, tuple[int, int]]:
    h, w = shape
    matrix = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
    c, s = abs(matrix[0, 0]), abs(matrix[0, 1])
    nw, nh = math.ceil(w * c + h * s) + 4, math.ceil(h * c + w * s) + 4
    matrix[:, 2] += [nw / 2 - w / 2, nh / 2 - h / 2]
    return matrix, (nw, nh)


def _body_rotation(mask: np.ndarray) -> float | None:
    """Fit the lower torso axis, rejecting wider sleeve rows and curved hems."""
    binary = np.pad(mask.astype(np.uint8), 1)
    distance = cv2.distanceTransform(binary, cv2.DIST_L2, 5)[1:-1, 1:-1]
    if distance.max() < 3:
        return None
    # Distance-based erosion is for orientation analysis ONLY. It suppresses
    # narrow sleeves/straps without ever changing the exported garment alpha.
    mask = distance > .65 * distance.max()
    ys, _ = np.nonzero(mask)
    if len(ys) < 50:
        return None
    height = int(ys.max() - ys.min() + 1)
    rows = []
    for y in range(int(ys.min() + .45 * height), int(ys.min() + .85 * height)):
        columns = np.flatnonzero(mask[y])
        if len(columns):
            rows.append((float((columns[0] + columns[-1]) / 2), float(y), float(columns[-1] - columns[0] + 1)))
    if len(rows) < 15:
        return None
    points = np.asarray(rows, dtype=np.float32)
    width = np.median(points[:, 2])
    points = points[(points[:, 2] >= .75 * width) & (points[:, 2] <= 1.25 * width), :2]
    if len(points) < 15 or np.ptp(points[:, 1]) < .2 * height:
        return None
    vx, vy, x0, y0 = cv2.fitLine(points, cv2.DIST_HUBER, 0, .01, .01).ravel()
    if abs(vy) < .5:
        return None
    residual = np.abs(points[:, 0] - (x0 + (points[:, 1] - y0) * vx / vy))
    if np.quantile(residual, .8) > max(1.5, width * .025):
        return None
    return -math.degrees(math.atan(float(vx / vy)))


def _estimate_rotation(alpha: np.ndarray, limit: float) -> float:
    if limit == 0:
        return 0.0
    mask = (alpha > 128).astype(np.uint8)
    scale = min(1.0, 300 / max(mask.shape))
    mask = cv2.resize(mask, None, fx=scale, fy=scale, interpolation=cv2.INTER_NEAREST)
    ys, xs = np.nonzero(mask)
    if len(xs) < 3:
        return 0.0
    # Turning a garment that was already straight is worse than leaving a slight
    # tilt, so rotate only on clear evidence. A slanted hem is not evidence.
    angle, gain = _symmetry_rotation(mask, limit)
    if gain < MIN_SYMMETRY_GAIN:
        return 0.0
    # The torso centreline is finer but easily fooled: use it only where both agree.
    body = _body_rotation(mask)
    return body if body is not None and abs(body - angle) <= 3 else angle


def _symmetry_rotation(mask: np.ndarray, limit: float) -> tuple[float, float]:
    """Angle that best mirrors the garment onto itself, and its gain over 0 degrees.

    Garments often run out of a phone photo. Pixels whose mirror image falls
    outside the photo say nothing about symmetry, so they are not compared.
    """
    frame = np.ones_like(mask)

    def score(angle: float) -> float:
        matrix, size = _rotation_matrix(mask.shape, angle)
        rotated = cv2.warpAffine(mask, matrix, size, flags=cv2.INTER_NEAREST)
        inside = cv2.warpAffine(frame, matrix, size, flags=cv2.INTER_NEAREST)
        total, best = np.count_nonzero(rotated), 0.0
        center = _axis_x(rotated)
        for axis in np.arange(center - 14, center + 15, 2):
            mirror = np.float32([[-1, 0, 2 * axis], [0, 1, 0]])
            reflected = cv2.warpAffine(rotated, mirror, size, flags=cv2.INTER_NEAREST)
            comparable = (inside & cv2.warpAffine(inside, mirror, size, flags=cv2.INTER_NEAREST)) > 0
            if np.count_nonzero(rotated[comparable]) < .8 * total:
                continue  # Too little left to judge; never win by cropping.
            both = np.count_nonzero((rotated & reflected)[comparable])
            either = np.count_nonzero((rotated | reflected)[comparable])
            best = max(best, both / max(1, either))
        return best

    level = score(0.0)
    coarse = max(np.arange(-limit, limit + .01, 3.0), key=score)
    scores = {float(x): score(x) for x in np.arange(coarse - 3, coarse + 3.01, .5) if abs(x) <= limit}
    top = max(scores.values())
    # Neighbouring angles tie at analysis resolution; use the middle of the plateau.
    best = float(np.mean([x for x, value in scores.items() if value >= top - .004]))
    return best, score(best) - level


def straighten_garment(rgba: np.ndarray, max_tilt: float = 35.0,
                       rotation_degrees: float | None = None) -> tuple[np.ndarray, float]:
    """Upright alignment on an expanded canvas. Positive override rotates CCW.

    Uniform rotation preserves sleeve proportions and patterns. It cannot unfold
    a sleeve, remove wrinkles, or reconstruct fabric missing from the photograph.
    """
    if rgba.ndim != 3 or rgba.shape[2] != 4 or rgba.dtype != np.uint8:
        raise ValueError("Expected a uint8 RGBA garment cutout")
    if not 0 <= max_tilt <= 45 or (rotation_degrees is not None and
            (not math.isfinite(rotation_degrees) or abs(rotation_degrees) > 45)):
        raise ValueError("Rotation must be within -45 to 45 degrees")
    angle = _estimate_rotation(rgba[..., 3], max_tilt) if rotation_degrees is None else rotation_degrees
    if abs(angle) < .01:
        return rgba.copy(), 0.0
    matrix, size = _rotation_matrix(rgba.shape[:2], angle)
    return _warp(rgba, np.vstack((matrix, [0, 0, 1])), size), float(angle)


def _warp(rgba: np.ndarray, matrix: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    """Premultiplied interpolation prevents dark/colored fringes during transforms."""
    a = rgba[..., 3:4].astype(np.float32) / 255
    premultiplied = np.concatenate((rgba[..., :3].astype(np.float32) * a, a), axis=2)
    warped = cv2.warpPerspective(premultiplied, matrix, size, flags=cv2.INTER_LINEAR)
    rgb = np.divide(warped[..., :3], warped[..., 3:4], out=np.zeros_like(warped[..., :3]), where=warped[..., 3:4] > 1e-6)
    return np.clip(np.concatenate((rgb, warped[..., 3:4] * 255), axis=2), 0, 255).astype(np.uint8)


def _perspective(rgba: np.ndarray, options: CleanupOptions) -> np.ndarray:
    corners = np.asarray(options.perspective_corners, dtype=np.float32)
    if corners.shape != (4, 2) or not np.isfinite(corners).all() or not cv2.isContourConvex(corners) or cv2.contourArea(corners, oriented=True) <= 0:
        raise ValueError("Provide four convex, ordered reference corners: TL TR BR BL")
    width = max(np.linalg.norm(corners[1] - corners[0]), np.linalg.norm(corners[2] - corners[3]))
    height = max(np.linalg.norm(corners[3] - corners[0]), np.linalg.norm(corners[2] - corners[1]))
    if width < 10 or height < 10 or abs(cv2.contourArea(corners)) < 100:
        raise ValueError("Perspective reference is too small")
    if options.perspective_aspect:
        width = height * options.perspective_aspect
    destination = np.float32([[0, 0], [width, 0], [width, height], [0, height]])
    matrix = cv2.getPerspectiveTransform(corners, destination)
    # Preserve ALL garment pixels, including sleeves outside the reference rectangle.
    ys, xs = np.nonzero(rgba[..., 3] > 0)
    bounds = np.float32([[[xs.min(), ys.min()], [xs.max(), ys.min()], [xs.max(), ys.max()], [xs.min(), ys.max()]]])
    denominators = bounds[0] @ matrix[2, :2] + matrix[2, 2]
    if denominators.min() <= 0 <= denominators.max():
        raise ValueError("Perspective horizon crosses the garment")
    projected = cv2.perspectiveTransform(bounds, matrix)[0]
    low = np.floor(projected.min(axis=0)) - 3
    high = np.ceil(projected.max(axis=0)) + 3
    size = tuple(int(v) for v in high - low)
    if min(size) < 1 or max(size) > max(rgba.shape[:2]) * 4 or size[0] * size[1] > 40_000_000:
        raise ValueError("Perspective correction is excessive; review the reference corners")
    matrix = np.array([[1, 0, -low[0]], [0, 1, -low[1]], [0, 0, 1]]) @ matrix
    return _warp(rgba, matrix, size)


def _ghost_volume(placed: np.ndarray) -> np.ndarray:
    """Shade the flat garment as if worn by an invisible form.

    Brightness falls off toward the silhouette (a rounded body under the fabric)
    with gentle top lighting. Hue/pattern are untouched; luminance changes are
    bounded to about 6% so the real colour is kept. This approximates a ghost-mannequin photo; it cannot
    reveal the inside back of a neckline that was never photographed.
    """
    import cv2
    solid = (placed[..., 3] > 127).astype(np.uint8)
    if not solid.any():
        return placed
    dist = cv2.distanceTransform(solid, cv2.DIST_L2, 5)
    # Normalise by the local garment half-width so sleeves round as well as the torso.
    reach = max(float(np.percentile(dist[solid > 0], 95)), 1.0)
    depth = np.clip(dist / reach, 0, 1)
    depth = cv2.GaussianBlur(depth, (0, 0), reach * 0.15 + 1)
    roundness = np.sqrt(depth)  # cylinder-like profile: flat centre, quick edge fall-off
    rows = np.linspace(0, 1, placed.shape[0], dtype=np.float32)[:, None]
    light = 0.95 + 0.05 * roundness - 0.01 * rows
    out = placed.copy()
    out[..., :3] = np.clip(placed[..., :3].astype(np.float32) * light[..., None], 0, 255).astype(np.uint8)
    return out


def _ghost_shadow(background: Image.Image, alpha: np.ndarray) -> None:
    """Soft ambient shadow plus a tighter contact shadow, as under studio lights."""
    for blur, strength, offset in ((28, 0.16, 18), (8, 0.10, 4)):
        shadow_alpha = Image.fromarray(alpha).filter(ImageFilter.GaussianBlur(blur))
        shadow_alpha = shadow_alpha.point(lambda x, k=strength: round(x * k))
        shadow = Image.new("RGBA", background.size, (40, 32, 28, 0))
        shadow.putalpha(shadow_alpha)
        background.alpha_composite(shadow, (0, offset))


def _compose(rgba: np.ndarray, options: CleanupOptions) -> Image.Image:
    mask = rgba[..., 3] > 2
    ys, xs = np.nonzero(mask)
    axis = _axis_x(mask)
    half_width = max(axis - xs.min(), xs.max() - axis) + 1
    height = ys.max() - ys.min() + 1
    # Padding is a minimum on every side; a non-square garment has more on one axis.
    available = options.size * (1 - 2 * options.padding) - 2 * math.ceil(options.feather_px * 3)
    scale = min(available / (2 * half_width), available / height)
    matrix = np.array([[scale, 0, options.size / 2 - axis * scale],
                       [0, scale, options.size / 2 - (ys.min() + ys.max()) * scale / 2],
                       [0, 0, 1]], dtype=np.float64)
    placed = _warp(rgba, matrix, (options.size, options.size))
    original_alpha = placed[..., 3].copy()
    alpha = np.asarray(Image.fromarray(original_alpha).filter(ImageFilter.GaussianBlur(options.feather_px))).copy()
    # Feather inward only: no expansion into undefined background colors/halos.
    alpha = np.minimum(alpha, original_alpha)
    placed[..., 3] = alpha
    background = Image.new("RGBA", (options.size, options.size), "white")
    if options.ghost:
        placed = _ghost_volume(placed)
        _ghost_shadow(background, alpha)
    elif options.shadow:
        shadow_alpha = Image.fromarray(alpha).filter(ImageFilter.GaussianBlur(10))
        shadow_alpha = shadow_alpha.point(lambda x: round(x * 0.10))
        shadow = Image.new("RGBA", background.size, (0, 0, 0, 0))
        shadow.putalpha(shadow_alpha)
        background.alpha_composite(shadow, (0, 7))
    background.alpha_composite(Image.fromarray(placed))
    return background.convert("RGB")


def clean_product_photo(
    input_path: str | Path,
    output_path: str | Path,
    options: CleanupOptions | Mapping[str, Any] | None = None,
) -> CleanupResult:
    """Write an sRGB product photo; low-area masks copy the original to needs_review.

    An explicit keep/exclusion mask can resolve hangers connected to the garment.
    No automatic silhouette warp can safely infer an unseen front-facing view.
    """
    opts = options if isinstance(options, CleanupOptions) else CleanupOptions(**(options or {}))
    opts.validate()
    source, target = Path(input_path), Path(output_path)
    if source.resolve() == target.resolve():
        raise ValueError("Output must not overwrite the source photo")
    try:
        image = _read_srgb(source)
    except (OSError, UnidentifiedImageError, ValueError, ImageCms.PyCMSError) as exc:
        LOG.warning("Skipping unreadable image %s: %s", source, exc)
        return CleanupResult("skipped", None, warnings=(str(exc),))

    if opts.mask_path:
        rgba = np.array(image.convert("RGBA"))
        rgba[..., 3] = _read_mask(Path(opts.mask_path), image.size)
    else:
        # Also bound downstream float32 warps, not just neural inference/matting.
        # Explicit coordinate-based CLI corrections retain their original canvas.
        if not opts.exclude_mask_path and opts.perspective_corners is None:
            image.thumbnail((WORKING_MAX_SIDE, WORKING_MAX_SIDE), Image.Resampling.LANCZOS)
        rgba = np.array(_segment(image, opts.model))
        # Preserve original garment colors in opaque interiors; matting decontaminates edges.
        opaque = rgba[..., 3] >= 254
        rgba[opaque, :3] = np.asarray(image)[opaque]
    if opts.exclude_mask_path:
        rgba[..., 3][_read_mask(Path(opts.exclude_mask_path), image.size) > 127] = 0
    rgba[..., 3] = _clean_alpha(rgba[..., 3])
    area = float(np.count_nonzero(rgba[..., 3] > 127) / rgba.shape[0] / rgba.shape[1])
    if area < 0.05:
        review = Path(opts.review_dir) if opts.review_dir else target.parent / "needs_review"
        review.mkdir(parents=True, exist_ok=True)
        copy = review / source.name
        if copy.exists() and copy.resolve() != source.resolve():
            import uuid
            copy = review / f"{source.stem}-{uuid.uuid4().hex[:8]}{source.suffix}"
        if copy.resolve() != source.resolve():
            shutil.copy2(source, copy)
        LOG.warning("Low mask area %.2f%%: %s -> %s", area * 100, source, copy)
        return CleanupResult("needs_review", copy, area, warnings=("Garment mask covers less than 5% of the image",))

    warnings = ("cropped",) if _runs_off_frame(rgba[..., 3]) else ()
    if opts.perspective_corners is not None:
        rgba = _perspective(rgba, opts)
    rgba, angle = straighten_garment(rgba, opts.max_tilt, opts.rotation_degrees)
    if opts.smooth_wrinkles:
        from wrinkle_editor import LocalWrinkleEditor
        editor = opts.wrinkle_editor or LocalWrinkleEditor()
        edited = editor.edit(Image.fromarray(rgba).copy())
        if not isinstance(edited, Image.Image) or edited.size != (rgba.shape[1], rgba.shape[0]):
            raise ValueError("Wrinkle editor must return an image with the original dimensions")
        rgba[..., :3] = np.asarray(edited.convert("RGB"))
    result = _compose(rgba, opts)
    target.parent.mkdir(parents=True, exist_ok=True)
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    result.save(target, format="JPEG" if opts.jpeg else "PNG", quality=95, subsampling=0, icc_profile=profile)
    return CleanupResult("ok", target, area, angle, warnings)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="Image or batch folder")
    parser.add_argument("output", type=Path, help="Output image or batch folder")
    parser.add_argument("--model", choices=MODELS, default="birefnet-general-lite")
    parser.add_argument("--jpeg", action="store_true", help="JPEG quality 95 instead of PNG")
    parser.add_argument("--ghost", action="store_true", help="Invisible-mannequin shading and studio shadow")
    parser.add_argument("--shadow", action="store_true")
    parser.add_argument("--rotation", type=float, help="Manual rotation in degrees, positive counterclockwise (-45..45)")
    parser.add_argument("--no-straighten", action="store_true", help="Keep the original orientation")
    parser.add_argument("--smooth-wrinkles", action="store_true")
    parser.add_argument("--wrinkle-plugin", help="Explicit module:factory implementing WrinkleEditor")
    parser.add_argument("--mask", type=Path, help="Reviewed keep mask (single image only)")
    parser.add_argument("--exclude-mask", type=Path, help="White marks hooks/hangers to exclude (single image)")
    parser.add_argument("--perspective-corners", type=float, nargs=8, metavar="XY", help="TL TR BR BL reference-plane coordinates (single image)")
    parser.add_argument("--perspective-aspect", type=float, help="Known reference plane width/height")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    if not args.input.exists():
        parser.error("Input path does not exist")
    if args.no_straighten and args.rotation is not None:
        parser.error("Choose either --rotation or --no-straighten")
    if args.input.is_dir() and (args.mask or args.exclude_mask or args.perspective_corners):
        parser.error("Per-image masks/corners cannot be applied to an entire folder")
    editor = None
    if args.smooth_wrinkles and args.wrinkle_plugin:
        module, factory = args.wrinkle_plugin.split(":", 1)
        editor = getattr(importlib.import_module(module), factory)()
    corners = tuple(zip(args.perspective_corners[::2], args.perspective_corners[1::2])) if args.perspective_corners else None
    opts = CleanupOptions(model=args.model, jpeg=args.jpeg, shadow=args.shadow, ghost=args.ghost,
                          max_tilt=0 if args.no_straighten else 35,
                          rotation_degrees=args.rotation,
                          mask_path=args.mask, exclude_mask_path=args.exclude_mask,
                          perspective_corners=corners, perspective_aspect=args.perspective_aspect,
                          smooth_wrinkles=args.smooth_wrinkles, wrinkle_editor=editor)
    folder = args.input.is_dir()
    if folder and args.input.resolve() == args.output.resolve():
        parser.error("Batch output must be a separate folder")
    files = sorted(args.input.rglob("*")) if folder else [args.input]
    failed = False
    for source in files:
        if not source.is_file() or (folder and source.suffix.lower() not in EXTENSIONS):
            continue
        if folder and args.output.resolve() in source.resolve().parents:
            continue
        # Retain the original extension in batch stems to avoid a.jpg/a.png collisions.
        target = args.output / source.relative_to(args.input).parent / (source.name + (".jpg" if args.jpeg else ".png")) if folder else args.output
        try:
            result = clean_product_photo(source, target, opts)
            LOG.info("%s: %s -> %s", result.status, source, result.output_path)
        except Exception:
            failed = True
            LOG.exception("Cleanup failed for %s; continuing batch", source)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
