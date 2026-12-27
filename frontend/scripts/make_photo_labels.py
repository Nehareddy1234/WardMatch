"""Writes public/photo/labels.json: the clothing names, already tokenised, for the in-browser recogniser.

Usage: python scripts/make_photo_labels.py path/to/tokenizer.json   (from the TinyCLIP model page)
"""
import json
import sys
from pathlib import Path

from tokenizers import Tokenizer

FRONTEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(FRONTEND.parent / 'backend'))
from clothing_classifier import LABELS  # noqa: E402

labels = [(category, label) for category, names in LABELS.items() for label in names]
tokenizer = Tokenizer.from_file(sys.argv[1])
tokenizer.enable_padding(pad_id=49407, pad_token='<|endoftext|>')
rows = tokenizer.encode_batch([f'a product photo of {label}' for _, label in labels])
(FRONTEND / 'public' / 'photo' / 'labels.json').write_text(json.dumps({
    'labels': labels, 'ids': [r.ids for r in rows], 'mask': [r.attention_mask for r in rows],
    'mean': [0.48145466, 0.4578275, 0.40821073], 'std': [0.26862954, 0.26130258, 0.27577711],
}, separators=(',', ':')))
