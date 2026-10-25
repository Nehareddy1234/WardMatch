import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server  # noqa: E402

SAMPLE_RSS = b"""<?xml version="1.0"?>
<rss version="2.0"><channel><title>Vogue</title>
<item><title>The Return of Boho Chic</title>
<description><![CDATA[<p>Fashion's favorite aesthetic is back for fall.</p>]]></description>
<link>https://vogue.example/a</link></item>
<item><title>Political News Roundup</title>
<description>Election coverage and policy.</description>
<link>https://vogue.example/b</link></item>
<item><title>The Best Denim Styles for Summer</title>
<description>What to wear right now.</description>
<link>https://vogue.example/c</link></item>
</channel></rss>"""

SAMPLE_ATOM = b"""<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<entry><title>Runway Report: Spring Silhouettes</title>
<summary>Designers embraced volume this season.</summary>
<link href="https://elle.example/a"/></entry>
</feed>"""


def test_parse_rss_feed():
    entries = server._parse_feed_bytes(SAMPLE_RSS)
    assert len(entries) == 3
    assert entries[0]["title"] == "The Return of Boho Chic"
    assert "aesthetic is back" in entries[0]["description"]
    assert "<p>" not in entries[0]["description"]
    assert entries[0]["link"] == "https://vogue.example/a"


def test_parse_atom_feed():
    entries = server._parse_feed_bytes(SAMPLE_ATOM)
    assert len(entries) == 1
    assert entries[0]["title"] == "Runway Report: Spring Silhouettes"
    assert entries[0]["link"] == "https://elle.example/a"


def test_parse_invalid_feed():
    assert server._parse_feed_bytes(b"this is not xml") == []


def test_fashion_filter():
    entries = server._parse_feed_bytes(SAMPLE_RSS)
    flags = [server._is_fashion_entry(e) for e in entries]
    assert flags[0] is True   # boho fashion aesthetic
    assert flags[1] is False  # politics
    assert flags[2] is True   # denim / wear


def test_normalize_brief_validates_and_caps():
    brief = server._normalize_brief({
        "season": "Fall 2026",
        "headline": "Moody romance rules",
        "themes": [{"name": "Boho revival", "description": "Fringe and suede return"}] * 10,
        "colors": [
            {"name": "Oxblood", "hex": "#4A0E0E"},
            {"name": "Bad", "hex": "blue"},
            {"name": "Butter", "hex": "#F5E6B8"},
        ],
        "silhouettes": ["barrel jean", ""],
        "styling_notes": ["layer knits"],
    })
    assert brief is not None
    assert brief["season"] == "Fall 2026"
    assert len(brief["themes"]) == 6
    assert [c["hex"] for c in brief["colors"]] == ["#4A0E0E", "#F5E6B8"]
    assert brief["silhouettes"] == ["barrel jean"]


def test_normalize_brief_empty_returns_none():
    assert server._normalize_brief({"themes": [], "colors": []}) is None


def test_parse_brief_json_strips_markdown_fences():
    raw = '```json\n{"headline": "h", "themes": [{"name": "t", "description": "d"}]}\n```'
    brief = server._parse_brief_json(raw, ["Vogue"])
    assert brief is not None
    assert brief["source"] == "rss+ai"
    assert brief["sources"] == ["Vogue"]


def test_parse_brief_json_garbage_returns_none():
    assert server._parse_brief_json("no json here", []) is None


def test_brief_from_headlines_shape():
    headlines = [{"title": "Trend One", "description": "about fashion"},
                 {"title": "Trend Two", "description": "more fashion"}]
    brief = server._brief_from_headlines(headlines, ["Elle"])
    assert brief["source"] == "rss"
    assert brief["headline"] == "This week in fashion"
    assert len(brief["themes"]) == 2


def test_cache_roundtrip(tmp_path, monkeypatch):
    cache_file = tmp_path / "trends_cache.json"
    monkeypatch.setattr(server, "TRENDS_CACHE_PATH", cache_file)
    payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "source": "rss+ai",
        "sources": ["Vogue"],
        "brief": {"headline": "h", "themes": [{"name": "t", "description": "d"}]},
    }
    server._save_trends_cache(payload)
    loaded = server._load_trends_cache()
    assert loaded is not None
    assert loaded["brief"]["headline"] == "h"


def test_cache_expired(tmp_path, monkeypatch):
    cache_file = tmp_path / "trends_cache.json"
    monkeypatch.setattr(server, "TRENDS_CACHE_PATH", cache_file)
    stale = (datetime.now(timezone.utc) - timedelta(hours=server.TREND_TTL_HOURS + 1)).isoformat()
    cache_file.write_text(json.dumps({
        "generated_at": stale,
        "source": "rss",
        "sources": [],
        "brief": {"headline": "old"},
    }), encoding="utf-8")
    assert server._load_trends_cache() is None


def test_cache_missing_file(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "TRENDS_CACHE_PATH", tmp_path / "nope.json")
    assert server._load_trends_cache() is None


def test_get_trend_brief_uses_cache(tmp_path, monkeypatch):
    import asyncio

    cache_file = tmp_path / "trends_cache.json"
    monkeypatch.setattr(server, "TRENDS_CACHE_PATH", cache_file)
    gen = datetime.now(timezone.utc).isoformat()
    cache_file.write_text(json.dumps({
        "generated_at": gen,
        "source": "rss+ai",
        "sources": ["Vogue"],
        "brief": {"headline": "cached", "themes": [{"name": "t", "description": "d"}]},
    }), encoding="utf-8")

    async def boom():
        raise AssertionError("network should not be touched when cache is fresh")

    monkeypatch.setattr(server, "_fetch_trend_headlines", boom)
    brief = asyncio.run(server.get_trend_brief(None, refresh=False))
    assert brief["headline"] == "cached"
    assert brief["from_cache"] is True
    assert brief["generated_at"] == gen


def test_get_trend_brief_feeds_only_without_key(monkeypatch):
    import asyncio

    async def fake_fetch():
        return ([{"title": "Headline A", "description": "fashion talk", "link": ""}], ["Vogue"])

    monkeypatch.setattr(server, "_fetch_trend_headlines", fake_fetch)
    monkeypatch.setattr(server, "_save_trends_cache", lambda p: None)
    brief = asyncio.run(server.get_trend_brief(None, refresh=True))
    assert brief["source"] == "rss"
    assert brief["themes"][0]["name"] == "Headline A"
    assert brief["from_cache"] is False


def test_trends_endpoint_contract(base_url, api):
    r = api.post(f"{base_url}/api/ai/trends", json={"refresh": True}, timeout=60)
    assert r.status_code in (200, 503)
    if r.status_code == 200:
        data = r.json()
        assert "headline" in data
        assert isinstance(data.get("themes"), list)
        assert "generated_at" in data
        assert data.get("source") in ("rss+ai", "rss", "ai")
