"""Deterministic geometry/compositing checks with a reviewed sample alpha.

The synthetic jacket fixture includes a hanger and tilt. The reviewed keep mask
isolates CV/compositing tests from model downloads and segmentation accuracy.
"""
from pathlib import Path
import numpy as np
import pytest
from PIL import Image
from product_photo import CleanupOptions, clean_product_photo

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture(scope="module")
def cleaned(tmp_path_factory):
    target = tmp_path_factory.mktemp("product") / "jacket.png"
    result = clean_product_photo(FIXTURES / "sample_garment.png", target,
        CleanupOptions(mask_path=FIXTURES / "sample_garment_mask.png"))
    assert result.status == "ok"
    assert abs(result.rotation_degrees + 16) < 2
    with Image.open(target) as image:
        yield image.copy()


def test_white_background(cleaned):
    pixels = np.asarray(cleaned)
    # All four 8% borders, not just one corner. Also ensure this is not all white.
    for edge in [pixels[:128], pixels[-128:], pixels[:, :128], pixels[:, -128:]]:
        assert np.all(edge == 255)
    assert np.count_nonzero(np.any(pixels < 245, axis=2)) > 100_000
    # Opaque fabric colors survive unchanged; no recoloring/contrast enhancement.
    assert np.any(np.all(pixels == [12, 95, 110], axis=2))


def test_centering(cleaned):
    mask = np.any(np.asarray(cleaned) < 245, axis=2)
    y, x = np.nonzero(mask)
    centers = []
    for row in mask[int(np.quantile(y, 0.2)):int(np.quantile(y, 0.85))]:
        columns = np.flatnonzero(row)
        if len(columns): centers.append((columns[0] + columns[-1]) / 2)
    assert abs(np.median(centers) - 800) < 3
    assert abs((y.min() + y.max()) / 2 - 800) < 3


def test_output_size(cleaned):
    assert cleaned.size == (1600, 1600)
    assert cleaned.mode == "RGB"
    assert cleaned.info.get("icc_profile")


def test_phone_photo_working_resolution_is_bounded(tmp_path, monkeypatch):
    import product_photo as photo
    source = tmp_path / 'phone.jpg'
    Image.new('RGB', (3672, 8160), (180, 120, 130)).save(source)
    seen = []
    def segment(image, model):
        seen.append(image.size)
        return image.convert('RGBA')
    monkeypatch.setattr(photo, '_segment', segment)
    result = photo.clean_product_photo(source, tmp_path / 'result.png')
    assert result.status == 'ok'
    assert max(seen[0]) <= 2048
    assert Image.open(tmp_path / 'result.png').size == (1600, 1600)


def test_matting_is_bounded_and_recovers_from_memory_error(monkeypatch):
    import sys
    from types import SimpleNamespace
    import product_photo as photo
    calls = []
    def remove(image, **options):
        calls.append((image.size, 'model'))
        return Image.new('L', image.size, 255)
    def matting(image, mask, *thresholds):
        assert image.size == mask.size
        calls.append((image.size, 'matting'))
        raise MemoryError('simulated exhausted refinement memory')
    def naive(image, mask):
        calls.append((image.size, 'fallback'))
        return image.convert('RGBA')
    monkeypatch.setitem(sys.modules, 'rembg', SimpleNamespace(remove=remove))
    monkeypatch.setitem(sys.modules, 'rembg.bg', SimpleNamespace(alpha_matting_cutout=matting, naive_cutout=naive))
    monkeypatch.setattr(photo, '_session', lambda model: object())
    result = photo._segment(Image.new('RGB', (1800, 2400)), 'isnet-general-use')
    assert result.size == (1800, 2400)
    assert all(max(size) <= 1024 for size, _ in calls)
    assert [step for _, step in calls] == ['model', 'matting', 'fallback']


def test_ghost_shading_darkens_edges_not_centre_and_keeps_alpha():
    import numpy as np
    import product_photo as photo
    rgba = np.zeros((200, 200, 4), np.uint8)
    rgba[40:160, 60:140] = (200, 150, 160, 255)
    out = photo._ghost_volume(rgba)
    assert (out[..., 3] == rgba[..., 3]).all()
    assert out[100, 100, 0] > out[100, 61, 0]          # centre brighter than edge
    assert out[100, 100, 0] >= 200 * 0.85              # bounded change
    assert photo.CleanupOptions().model == 'birefnet-general-lite'
