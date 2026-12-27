"""The web app builds the same AI instructions itself; this shared file keeps the two in step."""
import json
from pathlib import Path

from garment_prompts import NOUNS, look_prompt, refine_prompt

FIXTURE = Path(__file__).resolve().parents[2] / "frontend" / "tests" / "fixtures" / "prompts.json"


def cases():
    for category in [None, *NOUNS]:
        for tags in ([], ["embroidered Indian kurti"], ["skirt", "casual"]):
            for look in ("flat", "held", "ghost"):
                yield {"look": look, "category": category, "tags": tags, "prompt": look_prompt(look, category, tags)}
            yield {"instruction": " Make it longer. ", "category": category, "tags": tags, "prompt": refine_prompt(" Make it longer. ", category, tags)}


def test_web_app_prompts_match():
    assert json.loads(FIXTURE.read_text(encoding="utf-8")) == list(cases()), "run: python tests/test_prompt_fixture.py"


if __name__ == "__main__":
    FIXTURE.write_text(json.dumps(list(cases()), indent=1) + "\n", encoding="utf-8")
