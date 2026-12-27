import base64
import io

import numpy as np
from PIL import Image

import photo_enhance as pe


def garment(color, size=120):
    a = np.full((size, size, 3), 255, np.uint8)
    a[30:90, 30:90] = color
    return pe._encode(a)


def test_color_match_restores_drifted_hue_and_keeps_white_backdrop():
    real, drifted = garment((215, 150, 170)), garment((195, 160, 170))
    out = pe._decode(pe.match_colors(drifted, real))
    assert np.abs(out[60, 60].astype(int) - (215, 150, 170)).max() <= 3
    assert (out[2, 2] == 255).all()


def test_color_match_is_bounded():
    out = pe._decode(pe.match_colors(garment((20, 40, 200)), garment((200, 30, 30))))
    assert out[60, 60, 2] > out[60, 60, 0]  # still blue: a wrong garment stays visible


def test_lighting_brightens_dull_but_keeps_black_dark():
    assert pe._decode(pe.fix_lighting(garment((130, 90, 100))))[60, 60, 0] > 130
    out = pe._decode(pe.fix_lighting(garment((20, 20, 20))))
    assert out[60, 60].max() < 40 and (out[2, 2] == 255).all()


def test_blank_photo_is_returned_unchanged():
    blank = pe._encode(np.full((40, 40, 3), 255, np.uint8))
    assert pe.fix_lighting(blank) == blank and pe.match_colors(blank, blank) == blank


def test_lighting_lifts_dull_fabric_even_with_white_embroidery():
    a = pe._decode(garment((170, 120, 130))).copy()
    a[45:60, 45:75] = 250
    out = pe._decode(pe.fix_lighting(pe._encode(a)))
    assert out[80, 60, 0] > 175


def test_rotate_turns_clockwise_and_keeps_size_and_white_corners():
    a = np.full((200, 200, 3), 255, np.uint8)
    a[30:170, 85:115] = (120, 60, 60)
    out = pe._decode(pe.rotate_photo(pe._encode(a), 20))
    assert out.shape == a.shape and (out[0, 0] == 255).all() and (out[-1, -1] == 255).all()
    ys, xs = np.nonzero(out.min(axis=2) < 200)
    assert xs[ys < 60].mean() > xs[ys > 140].mean() + 20


def creased(stripe):
    """A cloth square with one soft vertical crease and one sharp coloured motif."""
    x = np.arange(400)
    shade = 1 - .25 * np.exp(-((x - 130) / 9.0) ** 2)
    a = np.full((400, 400, 3), 255, np.uint8)
    a[50:350, 50:350] = (np.array([150, 170, 200]) * shade[None, 50:350, None]).astype(np.uint8)
    a[150:200, 250:290] = stripe
    return pe._encode(a)


def test_enhance_softens_a_crease_but_keeps_motif_outline_and_backdrop():
    before = pe._decode(creased((200, 60, 60)))
    after = pe._decode(pe.enhance_real(creased((200, 60, 60))))
    depth = lambda im: int(im[300, 90, 1]) - int(im[300, 130, 1])
    assert depth(after) < .7 * depth(before)
    assert np.abs(after[175, 270].astype(int) - before[175, 270]).max() <= 14
    outside = before.min(axis=2) == 255
    assert (after[outside] >= 250).all()
    # Same silhouette: nothing was moved or drawn outside the garment.
    assert ((after.min(axis=2) < 212) == (before.min(axis=2) < 212)).mean() > .999


def test_enhance_keeps_the_colour_and_leaves_blank_alone():
    for color in ((190, 130, 20), (20, 20, 24), (232, 228, 220)):
        out = pe._decode(pe.enhance_real(garment(color)))[60, 60].astype(int)
        assert np.abs(out - color).max() <= 14
    blank = pe._encode(np.full((40, 40, 3), 255, np.uint8))
    assert pe.enhance_real(blank) == blank


def test_enhance_does_not_fade_black_and_white_prints():
    a = np.full((800, 800, 3), 255, np.uint8)
    a[100:700, 100:700] = 205
    for x in range(120, 680, 80):
        a[100:700, x:x + 40] = 45
    before, after = a, pe._decode(pe.enhance_real(pe._encode(a)))
    contrast = lambda im: int(im[400, 350, 0]) - int(im[400, 380, 0])  # ground minus stripe
    assert abs(contrast(after) - contrast(before)) < .12 * abs(contrast(before))


def test_off_white_ai_backdrop_becomes_white_and_a_real_scene_is_left_alone():
    a = np.full((120, 120, 3), 250, np.uint8); a[30:90, 30:90] = (40, 40, 60)
    out = pe._decode(pe.white_backdrop(pe._encode(a)))
    assert (out[2, 2] == 255).all() and np.abs(out[60, 60].astype(int) - (40, 40, 60)).max() <= 2
    a[:] = 120
    assert pe.white_backdrop(pe._encode(a)) == pe._encode(a)
