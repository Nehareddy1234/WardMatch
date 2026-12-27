"""Draws the home-screen icons for the installable web app: a hanger in the app's colours."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / 'web-app' / 'icons'
NAVY, YELLOW = '#2B3990', '#FFC54A'
S = 2048


def hanger(scale):
    layer = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    p = lambda x, y: (S / 2 + x * scale * S, S / 2 + y * scale * S)
    w = int(.055 * scale * S)
    def line(points):
        d.line([p(*q) for q in points], fill=YELLOW, width=w, joint='curve')
        for q in points:
            x, y = p(*q); d.ellipse((x - w / 2, y - w / 2, x + w / 2, y + w / 2), fill=YELLOW)
    r = .09
    d.arc((*p(-r - .0275, -.27 - r - .0275), *p(r + .0275, -.27 + r + .0275)), 180, 450, fill=YELLOW, width=w)
    line([(-r, -.27)]); line([(0, -.18), (0, -.08)])
    line([(0, -.08), (.38, .2), (-.38, .2), (0, -.08)])
    return layer


def icon(scale, rounded):
    base = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(base).rounded_rectangle((0, 0, S - 1, S - 1), radius=int(S * .22) if rounded else 0, fill=NAVY)
    return Image.alpha_composite(base, hanger(scale))


OUT.mkdir(parents=True, exist_ok=True)
for name, size, scale, rounded in [('icon-192', 192, .85, True), ('icon-512', 512, .85, True), ('maskable-512', 512, .68, False)]:
    icon(scale, rounded).resize((size, size), Image.LANCZOS).save(OUT / f'{name}.png')
