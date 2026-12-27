import cv2
import numpy as np
import pytest
from product_photo import straighten_garment, _rotation_matrix, _body_rotation


def asymmetric_garment():
    image = np.zeros((480, 400, 4), dtype=np.uint8)
    mask = np.zeros(image.shape[:2], dtype=np.uint8)
    cv2.rectangle(mask, (150, 120), (250, 400), 255, -1)
    cv2.fillPoly(mask, [np.array([[150,120],[80,180],[35,280],[100,250],[170,160]])], 255)
    cv2.fillPoly(mask, [np.array([[250,120],[320,155],[290,200],[240,165]])], 255)
    image[..., :3] = (18, 95, 120)
    image[..., 3] = mask
    return image


@pytest.mark.parametrize('tilt', [-25, -12, 0, 18, 30])
def test_asymmetric_sleeves_do_not_tilt_the_torso(tilt):
    garment = asymmetric_garment()
    matrix, size = _rotation_matrix(garment.shape[:2], tilt)
    tilted = cv2.warpAffine(garment, matrix, size)
    straightened, correction = straighten_garment(tilted)
    assert abs(correction + tilt) < 1.5
    assert abs(_body_rotation(straightened[..., 3] > 128)) < 1.5
    assert np.count_nonzero(straightened[..., 3] > 128) >= .98 * np.count_nonzero(tilted[..., 3] > 128)


def test_manual_rotation_preserves_pixels_and_disable_is_exact():
    garment = asymmetric_garment()
    same, angle = straighten_garment(garment, max_tilt=0)
    assert angle == 0
    assert np.array_equal(same, garment)
    rotated, angle = straighten_garment(garment, rotation_degrees=20)
    assert angle == 20
    assert rotated.shape[0] > garment.shape[0]
    opaque = rotated[..., 3] == 255
    assert np.max(np.abs(rotated[..., :3][opaque].astype(int) - [18,95,120])) <= 1
    with pytest.raises(ValueError):
        straighten_garment(garment, rotation_degrees=float('nan'))


def cut_off_skirt():
    """Upright flared skirt with a slanted hem, wider than the photo."""
    mask = np.zeros((600, 300), np.uint8)
    cv2.fillPoly(mask, [np.array([[90, 150], [210, 150], [340, 470], [150, 500], [-40, 440]])], 255)
    image = np.zeros((*mask.shape, 4), np.uint8)
    image[..., 3] = mask
    return image


def test_upright_garment_running_off_the_photo_is_left_alone():
    assert straighten_garment(cut_off_skirt())[1] == 0


def test_running_off_the_photo_is_reported():
    from product_photo import _runs_off_frame
    assert _runs_off_frame(cut_off_skirt()[..., 3])
    assert not _runs_off_frame(asymmetric_garment()[..., 3])


def test_tall_photos_are_padded_square_and_map_back():
    from PIL import Image
    from product_photo import _pad_square
    source = Image.fromarray(np.random.default_rng(0).integers(0, 255, (400, 180, 3), np.uint8))
    padded, box = _pad_square(source)
    assert padded.size == (400, 400)
    assert np.array_equal(np.asarray(padded.crop(box)), np.asarray(source))
