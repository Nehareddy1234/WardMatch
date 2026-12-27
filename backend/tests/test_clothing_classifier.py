import asyncio
import base64
import io

import numpy as np
import pytest
from PIL import Image
from fastapi import HTTPException

import server
import clothing_classifier as classifier


def test_confident_and_ambiguous_predictions():
    labels = [(category, values[0]) for category, values in classifier.LABELS.items()]
    scores = np.zeros(len(labels))
    scores[1] = 8
    result = classifier.rank_prediction(scores, labels)
    assert result['category'] == 'bottoms'
    assert not result['needs_review']
    assert classifier.rank_prediction(np.zeros(len(labels)), labels)['needs_review']
    scores[-1] = 20
    assert classifier.rank_prediction(scores, labels)['category'] is None


def test_color_ignores_white_background():
    image = Image.new('RGB', (100, 100), 'white')
    image.paste((35, 45, 80), (30, 10, 70, 90))
    assert classifier.dominant_color(image) == 'navy blue'
    image.paste((0, 90, 100), (30, 10, 70, 90))
    assert classifier.dominant_color(image) == 'teal'
    image.paste((186, 169, 174), (30, 10, 70, 90))
    assert classifier.dominant_color(image) == 'pink'
    image.paste((174, 118, 20), (30, 10, 70, 90))
    assert classifier.dominant_color(image) == 'mustard'


def test_classification_endpoint_needs_no_key(monkeypatch):
    monkeypatch.setattr(classifier, 'classify_clothing', lambda im: {'category': 'tops'})
    buffer = io.BytesIO()
    Image.new('RGB', (32, 32), 'blue').save(buffer, 'PNG')
    result = asyncio.run(server.classify_photo(server.ProductPhotoIn(image_b64=base64.b64encode(buffer.getvalue()).decode())))
    assert result['category'] == 'tops'


def test_invalid_photo_is_rejected():
    with pytest.raises(HTTPException) as error:
        asyncio.run(server.classify_photo(server.ProductPhotoIn(image_b64='not an image')))
    assert error.value.status_code == 422


def test_cleanup_uses_requested_local_model(monkeypatch):
    import product_photo
    selected = []
    def clean(source, target, options):
        selected.append(options.model)
        Image.new('RGB', (1600, 1600), 'white').save(target)
        return product_photo.CleanupResult('ok', target)
    monkeypatch.setattr(product_photo, 'clean_product_photo', clean)
    result = asyncio.run(server.cleanup_photo(server.ProductPhotoIn(
        image_b64=base64.b64encode(b'local image bytes').decode(), model='birefnet-general-lite')))
    assert selected == ['birefnet-general-lite']
    assert base64.b64decode(result['image_b64']).startswith(b'\x89PNG')


def _result(**scores):
    return {"scores": {**dict.fromkeys(classifier.LABELS, 0.0), **scores}}


def test_generated_blouse_is_not_accepted_for_a_skirt():
    assert classifier.is_different_garment(_result(tops=.5, outerwear=.3, bottoms=.08), 'bottoms')
    assert not classifier.is_different_garment(_result(bottoms=.4, tops=.35), 'bottoms')
    # A kurti may be labelled a top or a dress.
    assert not classifier.is_different_garment(_result(dresses=.7, tops=.2), 'tops')


def test_reshape_reports_a_different_garment(monkeypatch):
    import hf_reshape
    buffer = io.BytesIO()
    Image.new('RGB', (32, 32), 'white').save(buffer, 'PNG')
    photo = base64.b64encode(buffer.getvalue()).decode()
    seen = []
    monkeypatch.setattr(server, '_reshape_provider', lambda: 'huggingface')
    monkeypatch.setattr(hf_reshape, 'reshape_sync', lambda image, prompt: (seen.append(prompt), (photo, 'image/png'))[1])
    monkeypatch.setattr(classifier, 'classify_clothing', lambda image: _result(tops=.8, bottoms=.05))
    result = asyncio.run(server.reshape_photo(server.ReshapeIn(image_b64=photo, category='bottoms', tags=['skirt'])))
    assert result['different_garment'] and 'skirt' in seen[0]
