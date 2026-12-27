import base64
import io

import numpy as np
from PIL import Image, ImageDraw

import product_photo
from garment_cutout import make_cutout, measure


def _shirt():
    image = Image.new("RGBA", (400, 400), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rectangle((140, 80, 260, 320), fill=(200, 30, 30, 255))   # body, 120 wide
    draw.polygon([(140, 80), (60, 240), (90, 250), (140, 130)], fill=(200, 30, 30, 255))
    draw.polygon([(260, 80), (340, 240), (310, 250), (260, 130)], fill=(200, 30, 30, 255))
    draw.point((5, 5), fill=(0, 0, 0, 255))
    return image


def _b64(image):
    out = io.BytesIO()
    image.save(out, format="PNG")
    return base64.b64encode(out.getvalue()).decode()


def test_cutout_is_trimmed_transparent_and_ignores_sleeves_and_specks():
    result = make_cutout(_b64(_shirt()))
    image = Image.open(io.BytesIO(base64.b64decode(result["image_b64"])))
    assert image.mode == "RGBA" and image.size == (281, 241)
    assert image.getpixel((0, 0))[3] == 0
    fit = result["fit"]
    assert abs(fit["axis"] - .5) < .02
    assert abs(fit["body"] - 121 / 281) < .03  # not the 281 sleeve span


def test_waistband_is_measured_above_split_legs():
    mask = np.zeros((300, 200), bool)
    mask[:80, 50:150] = True
    mask[80:, 40:90] = mask[80:, 110:160] = True
    assert abs(measure(mask)["waist"] - .5) < .01


def test_segmentation_works_when_rembg_is_blocked(monkeypatch):
    monkeypatch.setattr(product_photo, "_REMBG_BLOCKED", True)
    monkeypatch.setattr(product_photo, "_direct_mask",
                        lambda image, model: Image.fromarray(np.asarray(image.convert("L")) < 200).convert("L"))
    photo = Image.new("RGB", (300, 200), "white")
    ImageDraw.Draw(photo).rectangle((100, 50, 200, 150), fill=(20, 40, 90))
    result = np.asarray(product_photo._segment(photo, "birefnet-general-lite"))
    assert result.shape == (200, 300, 4)
    assert result[100, 150].tolist() == [20, 40, 90, 255] and result[5, 5, 3] == 0


def _on_white(color):
    photo = Image.new("RGB", (400, 400), "white")
    ImageDraw.Draw(photo).rectangle((100, 80, 300, 330), fill=color)
    return photo


def test_coloured_garment_on_white_skips_the_model(monkeypatch):
    import garment_cutout
    monkeypatch.setattr(garment_cutout, "_segment", lambda *_: (_ for _ in ()).throw(AssertionError("model used")))
    result = make_cutout(_b64(_on_white((150, 40, 60))))
    assert abs(result["fit"]["ratio"] - 201 / 251) < .02


def test_white_garment_on_white_asks_the_model(monkeypatch):
    import garment_cutout
    asked = []

    def segment(image, model):
        asked.append(model)
        out = image.convert("RGBA")
        out.putalpha(Image.eval(image.convert("L"), lambda v: 0 if v == 255 else 255))
        return out
    monkeypatch.setattr(garment_cutout, "_segment", segment)
    make_cutout(_b64(_on_white((243, 243, 241))))
    assert asked == ["isnet-general-use"]
