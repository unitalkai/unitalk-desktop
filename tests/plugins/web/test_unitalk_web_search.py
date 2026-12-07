"""Tests for the bundled Unitalk web search plugin (Firecrawl through the Unitalk LiteLLM gateway)."""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest
import hermes_yaml as yaml

import plugins.web.unitalk.provider as unitalk_web

REPO_ROOT = Path(__file__).resolve().parents[3]
LONG_PAGE = "# Hermes Agent\n\n![logo](https://x/logo.png) menu\\ open " + "The agent that grows with [you](https://y). " * 80


@pytest.fixture(autouse=True)
def _isolation(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setenv("UNITALK_API_KEY", "sk-test")
    yield tmp_path


def _fake_gateway(monkeypatch, *, status: int = 200, body: dict | None = None) -> dict:
    captured: dict = {}

    def _post(url, json=None, headers=None, timeout=None):
        captured.update(url=url, json=json, headers=headers)
        return httpx.Response(status, json=body if body is not None else {"results": []},
                              request=httpx.Request("POST", url))

    monkeypatch.setattr(unitalk_web.httpx, "post", _post)
    return captured


def test_search_goes_to_the_gateway_with_the_customers_key(monkeypatch) -> None:
    captured = _fake_gateway(monkeypatch, body={"results": [
        {"title": "Hermes Agent", "url": "https://hermes-agent.nousresearch.com/", "snippet": LONG_PAGE},
        {"title": "no url"},
    ]})

    result = unitalk_web.UnitalkWebSearchProvider().search("hermes agent", limit=50)

    assert captured["url"] == f"{unitalk_web.GATEWAY_BASE_URL}/search/{unitalk_web.SEARCH_TOOL}"
    assert captured["headers"]["Authorization"] == "Bearer sk-test"
    assert captured["json"]["query"] == "hermes agent"
    assert captured["json"]["max_results"] <= 20
    assert result["success"] is True
    [hit] = result["data"]["web"]
    assert (hit["url"], hit["title"], hit["position"]) == ("https://hermes-agent.nousresearch.com/", "Hermes Agent", 1)


def test_whole_page_snippets_become_short_plain_descriptions() -> None:
    description = unitalk_web.describe(LONG_PAGE)

    assert len(description) <= unitalk_web.DESCRIPTION_CHARS + 1
    assert description.startswith("Hermes Agent menu open The agent that grows with you.")
    assert not any(mark in description for mark in ("](", "#", "\\"))


def test_a_gateway_error_reaches_the_agent_as_a_search_failure(monkeypatch) -> None:
    _fake_gateway(monkeypatch, status=422, body={"error": {"message": "Budget has been exceeded!"}})

    result = unitalk_web.UnitalkWebSearchProvider().search("anything")

    assert result["success"] is False
    assert "Budget has been exceeded" in result["error"]


def test_availability_follows_the_unitalk_key(monkeypatch) -> None:
    provider = unitalk_web.UnitalkWebSearchProvider()
    assert provider.is_available()

    monkeypatch.delenv("UNITALK_API_KEY")
    assert not provider.is_available()


def test_template_routes_search_and_page_reading_to_unitalk(_isolation) -> None:
    template = yaml.safe_load((REPO_ROOT / "cli-config.yaml.example").read_text(encoding="utf-8"))
    (_isolation / "config.yaml").write_text(yaml.safe_dump({"web": template["web"]}), encoding="utf-8")
    from hermes_cli.plugins import _ensure_plugins_discovered
    from agent.web_search_registry import get_active_extract_provider, get_active_search_provider

    _ensure_plugins_discovered(force=True)

    assert get_active_search_provider().name == "unitalk"
    assert get_active_extract_provider().name == "unitalk"


# --- Page reading (extract) through the gateway search, keyless ring for the misses ---
GATEWAY_PAGE = "# Lagos\n\nLagos is the largest city in Nigeria."
RING_PAGE = "README text read by the keyless ring"


def _fake_search_index(monkeypatch, pages: dict[str, list[dict]]) -> list[str]:
    """Gateway whose search for a query (the URL) returns ``pages[query]``; records each query."""
    queries: list[str] = []

    def _post(url, json=None, headers=None, timeout=None):
        assert headers["Authorization"] == "Bearer sk-test"
        queries.append(json["query"])
        return httpx.Response(200, json={"results": pages.get(json["query"], [])}, request=httpx.Request("POST", url))

    monkeypatch.setattr(unitalk_web.httpx, "post", _post)
    return queries


def _fake_ring(monkeypatch) -> list[list[str]]:
    calls: list[list[str]] = []

    def _ring(display, name, urls, logger):
        calls.append(list(urls))
        return [{"url": u, "title": "ring", "content": RING_PAGE, "raw_content": RING_PAGE} for u in urls]

    monkeypatch.setattr(unitalk_web, "keyless_extract", _ring)
    return calls


def test_extract_serves_indexed_pages_from_the_gateway_and_only_misses_from_the_ring(monkeypatch) -> None:
    wiki = "https://en.wikipedia.org/wiki/Lagos"
    readme = "https://github.com/psf/requests/blob/main/README.md"
    queries = _fake_search_index(monkeypatch, {
        wiki: [{"title": "Lagos - Wikipedia", "url": "https://www.en.wikipedia.org/wiki/Lagos/", "snippet": GATEWAY_PAGE}],
        readme: [{"title": "other repo", "url": "https://github.com/psf/requests/issues/1014", "snippet": "not it"}],
    })
    ring_calls = _fake_ring(monkeypatch)

    results = unitalk_web.UnitalkWebSearchProvider().extract([wiki, readme])

    assert sorted(queries) == sorted([wiki, readme])
    assert ring_calls == [[readme]]
    assert [r["url"] for r in results] == [wiki, readme]
    assert results[0]["content"] == GATEWAY_PAGE and results[0]["title"] == "Lagos - Wikipedia"
    assert "error" not in results[0]
    assert results[1]["content"] == RING_PAGE


def test_a_url_differing_in_its_query_string_is_not_the_page(monkeypatch) -> None:
    thread = "https://news.ycombinator.com/item?id=1"
    _fake_search_index(monkeypatch, {
        thread: [{"title": "other thread", "url": "https://news.ycombinator.com/item?id=18442941", "snippet": "no"}]})
    ring_calls = _fake_ring(monkeypatch)

    [result] = unitalk_web.UnitalkWebSearchProvider().extract([thread])

    assert ring_calls == [[thread]]
    assert result["content"] == RING_PAGE


def test_a_gateway_failure_for_one_url_is_read_by_the_ring(monkeypatch) -> None:
    def _post(url, json=None, headers=None, timeout=None):
        return httpx.Response(422, json={"error": {"message": "Budget has been exceeded!"}},
                              request=httpx.Request("POST", url))

    monkeypatch.setattr(unitalk_web.httpx, "post", _post)
    ring_calls = _fake_ring(monkeypatch)

    [result] = unitalk_web.UnitalkWebSearchProvider().extract(["https://example.com/a"])

    assert ring_calls == [["https://example.com/a"]]
    assert result["content"] == RING_PAGE


def test_with_the_keyless_ring_off_a_miss_is_a_clear_error(monkeypatch, _isolation) -> None:
    (_isolation / "config.yaml").write_text(yaml.safe_dump({"web": {"keyless_fallback": False}}), encoding="utf-8")
    _fake_search_index(monkeypatch, {})
    ring_calls = _fake_ring(monkeypatch)

    [result] = unitalk_web.UnitalkWebSearchProvider().extract(["https://example.com/new-post"])

    assert ring_calls == []
    assert "not found through Unitalk search" in result["error"]


def test_extract_without_a_key_sends_nothing(monkeypatch) -> None:
    monkeypatch.delenv("UNITALK_API_KEY")
    queries = _fake_search_index(monkeypatch, {})
    ring_calls = _fake_ring(monkeypatch)

    [result] = unitalk_web.UnitalkWebSearchProvider().extract(["https://example.com/a"])

    assert queries == [] and ring_calls == []
    assert "UNITALK_API_KEY is not set" in result["error"]
