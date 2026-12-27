"""Edit instructions that name the garment, so the AI does not turn it into another one.

A single prompt used to ask for "sleeves straight out" on everything, and a
skirt came back as a long-sleeved blouse.
"""
from __future__ import annotations

NOUNS: dict[str, tuple[str, ...]] = {  # first entry is the fallback
    "tops": ("top", "t-shirt", "shirt", "blouse", "sweater", "hoodie", "kurta", "kurti"),
    "bottoms": ("pair of bottoms", "skirt", "trousers", "jeans", "shorts", "palazzo"),
    "dresses": ("dress", "gown", "jumpsuit", "saree", "lehenga"),
    "outerwear": ("jacket", "coat", "blazer", "cardigan"),
    "shoes": ("pair of shoes", "sneakers", "sandals", "boots"),
    "accessories": ("accessory", "handbag", "hat", "belt", "scarf", "jewelry"),
}
# Whole-word matching would miss "kurta tunic"/"palazzo pants"; order matters for "t-shirt".
_UPPER = ("tops", "dresses", "outerwear")


def garment_noun(category: str | None, tags: list[str] | None) -> str:
    """The most specific name consistent with the category; unknown tags are never echoed."""
    if category not in NOUNS:
        return "garment"
    text = " ".join(tags or []).lower()
    return next((noun for noun in NOUNS[category][1:] if noun in text), NOUNS[category][0])


def look_prompt(look: str, category: str | None = None, tags: list[str] | None = None) -> str:
    noun = garment_noun(category, tags)
    if category in ("shoes", "accessories"):
        return (f"Clean product photo of this exact {noun}, neatly arranged, front view. "
                f"Keep it the same {noun} with the same shape, colour, material and details. Plain white background.")
    if category == "bottoms":
        pose = {"flat": "let it hang straight and even, waistband level at the top, as a clean online-shop photo, front view",
                "held": "show it hanging straight down as if held by its waistband, front view, no hands or hanger",
                "ghost": "show it as if worn by an invisible person: upright, symmetrical, filled out in a natural 3D shape with soft folds, like a fashion shop's product photo, front view, waistband level at the top, no mannequin, legs or skin visible"}[look]
        fixed = "Remove any hanger. Do not add sleeves, a neckline, a collar or buttons. "
    else:
        sleeves = "sleeves, if it has any, " if category not in _UPPER else "existing sleeves "
        pose = {"flat": f"let it hang straight and even, {sleeves}relaxed at the sides, as a clean online-shop photo, front view",
                "held": f"show it hanging straight down as if held by its shoulders, front view, {sleeves}hanging straight, no hands or hanger",
                "ghost": "show it as if worn by an invisible person: upright, symmetrical, filled out in a natural 3D shape with soft folds, like a fashion shop's product photo, front view, no mannequin, neck, arms or skin visible"}[look]
        fixed = "Remove any hanger. Keep it open or closed as it is. Do not add or remove sleeves, collar or buttons. "
    return (f"Iron this {noun}: remove all wrinkles and {pose}. It must stay the same {noun}. {fixed}"
            "Brighten the light. Keep the same width, proportions, full length, colour, fabric, pattern size, trims, embroidery and print exactly the same. Plain white background.")


def refine_prompt(instruction: str, category: str | None = None, tags: list[str] | None = None) -> str:
    noun = garment_noun(category, tags)
    return f"{instruction.strip()} Keep everything else about this {noun} exactly the same. Plain white background."
