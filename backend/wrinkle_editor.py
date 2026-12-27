"""Conservative local shading retouch; no synthesis or geometric unfolding."""
from __future__ import annotations

import cv2
import numpy as np
from PIL import Image


class LocalWrinkleEditor:
    """Soften modest crease contrast while protecting edges and chromatic detail.

    Prints and shadows cannot always be distinguished. Keep this opt-in and
    retain the source for review. Hidden fabric cannot be reconstructed here.
    """

    def edit(self, garment: Image.Image) -> Image.Image:
        rgba = np.asarray(garment.convert("RGBA")).copy()
        rgb = rgba[..., :3].astype(np.float32)
        luminance = cv2.cvtColor(rgb / 255, cv2.COLOR_RGB2GRAY) * 255
        # Preserve high-frequency weave; smooth only the medium-scale shading.
        base = cv2.GaussianBlur(luminance, (0, 0), 1.2)
        smooth = cv2.bilateralFilter(base, 31, 22, 10)
        delta = np.clip((smooth - base) * 0.75, -7, 7)
        lab = cv2.cvtColor(rgb / 255, cv2.COLOR_RGB2Lab)
        edges = cv2.Canny(luminance.astype(np.uint8), 35, 75)
        # Protect colored motifs even when their luminance matches the fabric.
        chroma = np.maximum(np.abs(cv2.Laplacian(lab[..., 1], cv2.CV_32F)),
                            np.abs(cv2.Laplacian(lab[..., 2], cv2.CV_32F)))
        edges[chroma > 3] = 255
        protected = cv2.dilate(edges, np.ones((37, 37), np.uint8)) > 0
        interior = cv2.distanceTransform((rgba[..., 3] > 250).astype(np.uint8), cv2.DIST_L2, 5)
        weight = np.clip((interior - 3) / 8, 0, 1)
        weight[protected] = 0
        delta *= weight
        # Equal RGB offsets preserve channel differences, with no clipping.
        delta = np.maximum(-rgb.min(axis=2), np.minimum(delta, 255 - rgb.max(axis=2)))
        rgba[..., :3] = np.rint(rgb + delta[..., None]).astype(np.uint8)
        return Image.fromarray(rgba)
