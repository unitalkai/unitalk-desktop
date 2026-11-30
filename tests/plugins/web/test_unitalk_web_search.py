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


def test_template_routes_search_to_unitalk_and_leaves_extract_to_another_backend(_isolation) -> None:
    template = yaml.safe_load((REPO_ROOT / "cli-config.yaml.example").read_text(encoding="utf-8"))
    (_isolation / "config.yaml").write_text(yaml.safe_dump({"web": template["web"]}), encoding="utf-8")
    from hermes_cli.plugins import _ensure_plugins_discovered
    from agent.web_search_registry import get_active_extract_provider, get_active_search_provider

    _ensure_plugins_discovered(force=True)

    assert get_active_search_provider().name == "unitalk"
    extract = get_active_extract_provider()
    assert extract is None or extract.name != "unitalk"
