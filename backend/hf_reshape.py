"""Free garment reshaping (ironed flat lay / held up / ghost mannequin) via a public Hugging Face Space.

The photo is uploaded to the Space's server (third party). Public Spaces have
queues and daily GPU limits for anonymous users; an optional free HF_TOKEN in
backend/.env raises the limit. The Space can change or go offline at any time.
"""
from __future__ import annotations

import base64
import io
import os
import re
import tempfile
from pathlib import Path

from PIL import Image

# Tried in order. Both are run by the model's own maker. The first is newer and
# asks for much less of the free daily limit per picture.
SPACES = ("black-forest-labs/flux-3-image-klein", "black-forest-labs/FLUX.1-Kontext-Dev")


class HFReshapeError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def _limit_message(text: str) -> str:
    wait = re.search(r"in (\d+):(\d\d):\d\d", text)
    when = f"Try again in about {int(wait[1])} h {int(wait[2])} min" if wait else "It resets 24 hours after your first use"
    more = "" if os.environ.get("HF_TOKEN", "").strip() else " A free Hugging Face account gives more than twice as much: add its token as HF_TOKEN in backend/.env."
    return f"Today's free AI redraw limit is used up. {when}.{more}"


def _generate(space: str, token: str | None, source: Path, prompt: str):
    from gradio_client import Client, handle_file

    client = Client(space, token=token, verbose=False)
    if "klein" in space.lower():
        return client.predict(prompt=prompt, input_images=[{"image": handle_file(str(source)), "caption": None}],
                              randomize_seed=True, width=1024, height=1024, num_inference_steps=8,
                              guidance_scale=1.0, prompt_upsampling=False, api_name="/generate")
    return client.predict(handle_file(str(source)), prompt, 0, True, 2.5, 28, api_name="/infer")


def reshape_sync(image_b64: str, prompt: str) -> tuple[str, str]:
    """Blocking call; run in a worker thread. Returns (png_b64, mime)."""
    raw = base64.b64decode(image_b64, validate=True)
    chosen = os.environ.get("HF_RESHAPE_SPACE", "").strip()
    spaces = (chosen,) if chosen else SPACES
    token = os.environ.get("HF_TOKEN", "").strip() or None
    with tempfile.TemporaryDirectory(prefix="wardmatch-hf-") as directory:
        source = Path(directory) / "garment.png"
        photo = Image.open(io.BytesIO(raw)).convert("RGB")
        photo.thumbnail((1024, 1024))  # the most the model reads; keeps the upload small
        photo.save(source)
        # A second go at the better model first: the odd dropped connection is common.
        for space in (spaces[0], *spaces):
            try:
                result = _generate(space, token, source, prompt)
                break
            except Exception as exc:  # gradio_client raises many types for queue/quota/offline
                text = str(exc)
                if "quota" in text.lower() or "exceeded" in text.lower():
                    raise HFReshapeError(429, _limit_message(text))  # shared by every free Space
                if token and ("401" in text or "invalid" in text.lower() and "token" in text.lower()):
                    raise HFReshapeError(401, "Hugging Face did not accept HF_TOKEN. Create a new token and paste it into backend/.env.")
                failure = type(exc).__name__
        else:
            raise HFReshapeError(502, f"The free Hugging Face demo failed or is busy ({failure}). Try again in a minute.")
        path = result[0] if isinstance(result, (list, tuple)) else result
        if isinstance(path, dict):
            path = path.get("path")
        if not path or not Path(path).exists():
            raise HFReshapeError(502, "The Hugging Face demo returned no image. Try again.")
        out = io.BytesIO()
        Image.open(path).convert("RGB").save(out, format="PNG")
        try:
            Path(path).unlink()
        except OSError:
            pass
    return base64.b64encode(out.getvalue()).decode("ascii"), "image/png"
