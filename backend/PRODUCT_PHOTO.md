# Product photo cleanup (Python 3.10+; no paid API)

Install `backend/requirements.txt`, then use **Add items → Product photo cleanup**
with the Python backend running. Photos go to that configured backend, not a paid
image service. First use downloads the open-source model; subsequent runs use its
local cache (`backend/.models/`, overridable with `U2NET_HOME`). Low-area masks are copied to `backend/needs_review/`; nothing is saved
into the wardrobe until cleanup succeeds. Disable the toggle to retain the original.

```python
from product_photo import clean_product_photo, CleanupOptions
result = clean_product_photo("raw.jpg", "product.png", CleanupOptions())
# result.status: "ok", "needs_review" (<5% mask area), or "skipped" (unreadable)
```

From `backend/`:

```powershell
python product_photo.py raw.jpg product.png
python product_photo.py ./raw-folder ./clean-folder --shadow
python product_photo.py ./raw-folder ./clean-folder --jpeg --model birefnet-general
python -m pytest tests/test_product_photo.py -q
```

Default output is 1600×1600 sRGB PNG, pure white, with at least 8% padding per side.
A non-square garment necessarily has more padding on one axis. JPEG uses quality 95.
The pipeline uses rembg alpha matting, largest-component filtering, small open/close
kernels, PCA/minAreaRect candidates ranked by mirror symmetry, expanded-canvas
rotation, uniform scaling and 1–2 px inward feathering. It preserves opaque source
colors; only edge matting/interpolation changes boundary pixels. Shadow is off by default.
Untagged images are assumed sRGB; tagged inputs are converted to sRGB.

**Geometry/segmentation limits:** a single silhouette cannot identify true perspective
or reconstruct a hanging garment as a physical flat-lay. Automatic processing only
rotates and uniformly scales; it does not invent folds or warp sleeves. For a known
flat reference plane, supply `--perspective-corners TLx TLy TRx TRy BRx BRy BLx BLy`
and optionally `--perspective-aspect WIDTH/HEIGHT` (a numeric ratio). The homography
expands its canvas to retain sleeves outside that reference. Coordinates are in the
EXIF-oriented source image. Never use the clothing silhouette as a rectangular reference.

General foreground models can retain an attached hanger/hook or misidentify fabric;
small morphology removes thin/detached clutter but cannot guarantee garment-only masks.
Inspect results. For difficult images use `--exclude-mask props.png` (white removes)
or `--mask reviewed-alpha.png` (white keeps), matching the oriented photo dimensions.
These per-image corrections are CLI/Python options, not batch-wide or app UI controls.
The area threshold is a heuristic, not a calibrated model confidence score.

`--smooth-wrinkles --wrinkle-plugin your_module:create_editor` loads an explicitly
configured `WrinkleEditor.edit(RGBA) -> Image` implementation. No generative model is bundled
or called by default. Plugins may alter patterns/colors or transmit images; select one
deliberately. The original alpha and dimensions are enforced around the plugin output.

Three deterministic pytest tests use a synthetic tilted jacket and reviewed mask in
`backend/tests/fixtures/` to check white borders, centering, output size, sRGB tagging,
and opaque colors. They do not measure neural segmentation quality or download weights.
See [rembg usage](https://github.com/danielgatis/rembg/blob/main/USAGE.md) and the
[Python 3.10-compatible pinned release](https://pypi.org/project/rembg/2.0.67/).

Verification: the three deterministic output tests pass. A local ISNet + alpha-matting
run on the raw half of the supplied jacket screenshot also succeeded; the hook/hanger
were absent on visual inspection. The screenshot's limited source resolution remains
visible after enlargement. No external image-edit API was used.

## Local clothing classification

`POST /api/photos/classify` accepts `{ "image_b64": "..." }` without a key.
`clothing_classifier.py` uses the pinned, quantized
[CLIP ONNX model](https://huggingface.co/Xenova/clip-vit-base-patch32)
with the published tokenizer and normalization constants. It runs on CPU with
ONNX Runtime, stores weights under `backend/.models/clip`, and never uploads photos.
First use downloads approximately 154 MB. Internet is unnecessary once both models
are cached. No PyTorch runtime or custom training is needed.

Predictions cover tops, bottoms, dresses, outerwear, shoes and accessories, plus
an unknown category. Category scores are relative prompt-match scores, not calibrated
accuracy probabilities. Close/weak matches are marked `needs_review`; unknown inputs
have no automatic category. Color is an approximate dominant foreground palette
match, and tags describe garment type only (no guesses about fabric or occasion).
Labels always remain editable. Classifier quality varies, especially for layered
outfits and regional garments; inspect suggestions before saving.

In the app, imports run cleanup then classification and display the actual output
before saving. Cleanup failure retains the original and requires either retry or
disabling cleanup; classification failure preserves any successful cleaned image.
Use `./start-local.ps1 -BackendOnly` to start the service if Expo is already open.

## Large photos and alternative offline cleanup

Phone photos previously entered closed-form alpha matting at their full size. One
3672×8160 upload requested a 5.58 GiB array and failed. Automatic processing now
bounds the working image to 2048 px and matting to 1024 px on the longest side,
then composites to 1600×1600. Original files are retained. Explicit CLI masks and
perspective coordinates keep their source coordinate system. If matting runs out
of memory, the local model's soft alpha is used instead of failing the image.
ONNX CPU memory arenas are disabled, and segmentation sessions are released after
each photo rather than retaining peak activation buffers for several models.
BiRefNet Lite is slower and has a larger peak working set than ISNet on CPU;
it is an explicit per-photo alternative, not a parallel batch worker.

Each app photo has **Try alternate cleanup (local BiRefNet)**. This runs
`birefnet-general-lite` on the original photo, never on an already composited
preview. Its public model download is about 224 MB; both segmentation models and
the classifier work without Internet once cached in `backend/.models`.
The alternate mode is also available via CLI `--model birefnet-general-lite` or
API `{ "image_b64": "...", "model": "birefnet-general-lite" }`.

A cleanup error is shown above the affected photo. Failed cleanup does not trigger
classification of the surrounding floor/wall. Successful retries refresh automatic
labels; fields manually edited by the user remain unchanged.

Offline options researched: [rembg's model catalogue](https://github.com/danielgatis/rembg),
[BiRefNet's official implementation](https://github.com/ZhengPeng7/BiRefNet), and
[PyMatting's allocation/solver implementation](https://github.com/pymatting/pymatting/blob/master/pymatting/laplacian/cf_laplacian.py).
The existing ISNet remains the default; BiRefNet Lite supplies an alternative for
difficult masks without a paid image service. Neither guarantees correct garment
boundaries for every photo. Sleeves already outside the source frame cannot be recovered.

Verified on the actual mustard-shirt and 3672×8160 pink-kurti uploads. Both
completed with BiRefNet Lite and CLIP while Python network connections were
blocked. The live app's three-photo retry completed successfully; the alternate
kurti retry refreshed its category and retained a manually edited color.
Regression tests cover oversized input, matting-memory fallback, alternate-model
routing, output geometry and keyless classification. The browser keeps these
photos pending for the user's review rather than saving them automatically.

## Garment straightening

Automatic cleanup now estimates the torso axis from a distance-transform core,
fits row centers robustly, and falls back to PCA/minimum-area-rectangle symmetry
when a reliable torso cannot be found. Drooping sleeves and narrow straps are
excluded only from orientation analysis; the full original alpha is rotated on
an expanded canvas, preserving sleeves, proportions, colors and patterns.
The result is centered and fitted into the same white square with 8% minimum padding.

Python: `straighten_garment(rgba_uint8, max_tilt=35, rotation_degrees=None)` returns
`(straightened_rgba, applied_angle)`. The regular `clean_product_photo` function
uses it automatically. For manual correction, use `CleanupOptions(rotation_degrees=-8)`
or `python product_photo.py input.jpg output.png --rotation -8`. Positive angles
rotate counterclockwise. `--no-straighten` retains the source orientation.
The cleanup endpoint also accepts `rotation_degrees` between -45 and 45.

This aligns the photographed garment; folded sleeves, wrinkles, and fabric
outside the original photograph still require physical rearrangement or editing.

## Optional wrinkle and fold-shadow softening

Select **Soften wrinkles & fold shadows (offline)** below a cleaned photo.
The preview can be reverted with **Restore before smoothing**. Retouching is
off by default and always reruns from the original with the selected segmentation
model, preventing cumulative smoothing. Manual labels remain unchanged.

CLI: `python product_photo.py input/ output/ --smooth-wrinkles`. Python:
`CleanupOptions(smooth_wrinkles=True)`. API: `smooth_wrinkles: true`.
The built-in `LocalWrinkleEditor` uses OpenCV bilateral filtering on medium-scale
brightness, protects strong/chromatic edges and alpha boundaries, and bounds
RGB changes to seven levels. No extra model, Internet, or paid API is required.
It reduces modest crease contrast; it cannot unfold sleeves, remove deep folds,
or reliably distinguish every printed line from a wrinkle. Inspect patterns
and embroidery before saving.

The existing `WrinkleEditor` interface / `--wrinkle-plugin module:factory` remains
available for explicitly configured image-edit models; none is downloaded or
invoked by default. Filtering reference: [OpenCV documentation](https://docs.opencv.org/4.11.0/d4/d13/tutorial_py_filtering.html).

## Default model and ghost-mannequin presentation

BiRefNet-lite is now the default segmentation model: on real phone photos of
garments on tiled floors it keeps sleeve tips and leaves no floor fragments, where
ISNet did. ISNet remains the **alternate cleanup** option.

The app requests `ghost: true` by default: the cut-out garment gets rounded volume
shading (edges up to ~6% darker, pattern and hue unchanged) and a soft studio
shadow, approximating an invisible-mannequin photo. CLI: `--ghost`. This is shading,
not 3D reconstruction: it does not add an inner back-neck panel or reshape a flat lay.

## Enhance

`POST /api/photos/reshape` makes a flat-lay, held-up or mannequin photo; an optional
`instruction` (300 characters) refines an enhanced photo instead. The photo goes to a
public Hugging Face demo by default, or Gemini with `RESHAPE_PROVIDER=gemini`. After a
look, the garment's median colour is matched to the source photo within a bounded range.
`POST /api/photos/fix-lighting` is offline. Generated photos can alter small details, so
the app keeps the real photo with the item.

## Enhance

`POST /api/photos/enhance` (`photo_enhance.enhance_real`) runs offline on the real photo. It reduces
crease-width brightness changes and lifts the light slightly; it never moves or draws fabric, so deep
folds stay. Areas with colour changes or crisp edges (prints, embroidery) are left alone.

New photos are enhanced automatically on the Add screen: the AI redraw when "Enhance with AI" is on, the
piece's type is known and the free limit allows, otherwise the offline version. The cut-out is kept as the original.

`POST /api/photos/reshape` is the AI redraw. It uploads the photo to a third party and
generates a new picture, so details can differ from the real garment.
