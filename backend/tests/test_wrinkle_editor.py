from pathlib import Path
import numpy as np
from PIL import Image
from wrinkle_editor import LocalWrinkleEditor
from product_photo import CleanupOptions, clean_product_photo


def test_softens_shading_preserves_alpha_and_channel_differences():
    image = np.zeros((180, 180, 4), dtype=np.uint8)
    x = np.arange(140)
    shade = np.rint(12 * np.sin(x / 6)).astype(np.int16)
    image[20:160, 20:160, :3] = np.array([150, 110, 80]) + shade[None, :, None]
    image[20:160, 20:160, 3] = 255
    result = np.asarray(LocalWrinkleEditor().edit(Image.fromarray(image)))
    assert np.array_equal(result[..., 3], image[..., 3])
    assert np.array_equal(result[image[..., 3] == 0], image[image[..., 3] == 0])
    assert result[60:120, 60:120, 0].std() < image[60:120, 60:120, 0].std()
    assert np.max(np.abs(result.astype(int) - image.astype(int))) <= 7
    assert np.array_equal(result[..., 0].astype(int)-result[..., 1], image[..., 0].astype(int)-image[..., 1])


def test_sharp_print_and_uniform_fabric_unchanged():
    image = np.full((120, 120, 4), 255, dtype=np.uint8)
    image[..., :3] = [120, 70, 50]
    image[:, 60:, :3] = [20, 20, 20]
    result = np.asarray(LocalWrinkleEditor().edit(Image.fromarray(image)))
    np.testing.assert_array_equal(result, image)


def test_builtin_editor_integrates_with_cleanup(tmp_path):
    fixtures = Path(__file__).parent / 'fixtures'
    out = tmp_path / 'smooth.png'
    result = clean_product_photo(fixtures / 'sample_garment.png', out,
        CleanupOptions(mask_path=fixtures / 'sample_garment_mask.png', smooth_wrinkles=True))
    assert result.status == 'ok'
    pixels = np.asarray(Image.open(out))
    assert pixels.shape == (1600, 1600, 3)
    assert np.all(pixels[:128] == 255)
