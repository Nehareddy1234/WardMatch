"""Draws assets/images/mannequin.png: a plain, faceless, armless shop mannequin.

Armless on purpose: sleeves in flat garment photos hang freely and would never line up
with drawn arms. Landmarks here must match BODY in src/mannequin-fit.ts.
Run from frontend/: python scripts/make_mannequin.py
"""
from pathlib import Path
import cv2
import numpy as np
from scipy.interpolate import PchipInterpolator
from PIL import Image

W, H, CX, S = 1200, 2200, 600, 1
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
depth = np.zeros((H, W), np.float32)

def limb(points, squash=1.0):
    """points: (y, centre x, half width). Elliptical cross sections, joined smoothly."""
    global depth
    p = np.array(points, float)
    y = np.arange(H)
    inside = (y >= p[0, 0]) & (y <= p[-1, 0])
    c = PchipInterpolator(p[:, 0], p[:, 1])(np.clip(y, p[0, 0], p[-1, 0]))[:, None]
    r = np.maximum(PchipInterpolator(p[:, 0], p[:, 2])(np.clip(y, p[0, 0], p[-1, 0])), .01)[:, None]
    z = np.sqrt(np.maximum(0, 1 - ((xx - c) / r) ** 2)) * r * squash * inside[:, None]
    k = 14.0
    depth = np.where((z > 0) & (depth > 0), k * np.logaddexp(z / k, depth / k) - k * np.log(2) * np.exp(-np.abs(z - depth) / k), np.maximum(z, depth))

limb([(40, 600, 0), (48, 600, 38), (75, 600, 74), (130, 600, 94), (185, 600, 90), (240, 600, 68), (275, 600, 40), (290, 600, 0)], 1.05)
limb([(225, 600, 44), (300, 600, 43), (345, 600, 50), (372, 600, 80), (395, 600, 140), (420, 600, 172), (460, 600, 184), (520, 600, 178),
      (590, 600, 160), (680, 600, 134), (765, 600, 120), (850, 600, 142), (950, 600, 172), (1020, 600, 176), (1075, 600, 150), (1110, 600, 60), (1118, 600, 0)], .62)
for side in (-1, 1):
    limb([(940, 600 + side * 84, 50), (1010, 600 + side * 88, 86), (1100, 600 + side * 89, 87), (1250, 600 + side * 87, 75), (1420, 600 + side * 84, 56), (1490, 600 + side * 84, 52),
          (1600, 600 + side * 86, 57), (1720, 600 + side * 86, 48), (1900, 600 + side * 84, 29), (1980, 600 + side * 84, 27), (2040, 600 + side * 90, 36), (2090, 600 + side * 98, 47), (2118, 600 + side * 101, 42), (2130, 600 + side * 101, 0)], .8)

mask = (depth > 0).astype(np.float32)
soft = cv2.GaussianBlur(depth, (0, 0), 5)
gy, gx = np.gradient(soft)
n = np.dstack([-gx, -gy, np.full_like(gx, .9)])
n /= np.linalg.norm(n, axis=2, keepdims=True)
def lit(v):
    v = np.array(v, float); v /= np.linalg.norm(v)
    return np.clip((n * v).sum(2), 0, 1)
shade = .50 + .40 * lit((-.5, -.55, .8)) + .12 * lit((.8, -.1, .4)) + .10 * lit((-.35, -.45, .85)) ** 24
rgb = np.clip(shade[..., None] * np.array([226, 227, 234]), 0, 255)
alpha = cv2.GaussianBlur(mask, (0, 0), 1.0) * 255
# Fill colour under soft edges, then put a contact shadow beneath the feet.
shadow = np.exp(-(((xx - CX) / 230) ** 2 + ((yy - 2126) / 20) ** 2) * 1.6) * 70
a = alpha + shadow * (1 - alpha / 255)
blurred = cv2.GaussianBlur(rgb * mask[..., None], (0, 0), 3) / np.maximum(cv2.GaussianBlur(mask, (0, 0), 3), 1e-3)[..., None]
rgb = np.where(mask[..., None] > 0, rgb, blurred)
rgb = (rgb * alpha[..., None] / 255 + np.array([23, 27, 58]) * (shadow * (1 - alpha / 255))[..., None] / 255) / np.maximum(a, 1e-3)[..., None] * 255
out = Image.fromarray(np.dstack([rgb, a]).clip(0, 255).astype(np.uint8)).resize((900, 1650), Image.Resampling.LANCZOS)
out.save(Path(__file__).parent.parent / "assets/images/mannequin.png", optimize=True)
