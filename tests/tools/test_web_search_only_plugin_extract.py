"""A keyed search-only web plugin must not become the web_extract backend.

The autodetect ladder took the first available plugin provider for BOTH capabilities, so a keyed
search-only plugin became the extract backend on an install with no ``web.extract_backend``;
``_resolve_extract_provider`` then refused it ("is a search-only backend") instead of the keyless
walk serving the read.
"""
from __future__ import annotations

import pytest

from plugins.web._common import BaseWebSearchProvider


class _SearchOnlyProvider(BaseWebSearchProvider):
    NAME = "search-only-test"
    DISPLAY_NAME = "Search Only"
    KEY_ENV = "SEARCH_ONLY_TEST_KEY"

    def search(self, query: str, limit: int = 5) -> dict:
        return {"success": True, "data": {"web": []}}


@pytest.fixture
def search_only_keyed_install(tmp_path, monkeypatch):
    from agent import web_search_registry
    from tools import web_tools
    from tools import tool_backend_helpers as helpers

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setenv("SEARCH_ONLY_TEST_KEY", "sk-test")
    for var in ("UNITALK_API_KEY", "TAVILY_API_KEY", "PERPLEXITY_API_KEY", "EXA_API_KEY", "PARALLEL_API_KEY",
                "KEENABLE_API_KEY", "FIRECRAWL_API_KEY", "FIRECRAWL_API_URL", "BRAVE_SEARCH_API_KEY", "SEARXNG_URL"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setattr(web_tools, "_load_web_config", dict)
    monkeypatch.setattr(helpers, "_raw_section", lambda section: None)
    monkeypatch.setattr(web_tools, "_ddgs_package_importable", lambda: False)
    monkeypatch.setattr(web_tools, "_is_tool_gateway_ready", lambda: False)
    from hermes_cli.plugins import _ensure_plugins_discovered

    _ensure_plugins_discovered(force=True)
    monkeypatch.setitem(web_search_registry._providers, _SearchOnlyProvider.NAME, _SearchOnlyProvider())
    return web_tools


def test_extract_skips_a_keyed_search_only_plugin(search_only_keyed_install) -> None:
    web_tools = search_only_keyed_install
    from agent.web_search_registry import get_provider

    plugin = get_provider(_SearchOnlyProvider.NAME)
    assert plugin is not None and plugin.is_available() and not plugin.supports_extract()

    assert web_tools._get_extract_backend() != _SearchOnlyProvider.NAME
    provider, error = web_tools._resolve_extract_provider(web_tools._get_extract_backend())
    assert error is None and provider is not None and provider.supports_extract()


def test_search_still_autodetects_the_keyed_search_plugin(search_only_keyed_install) -> None:
    assert search_only_keyed_install._get_search_backend() == _SearchOnlyProvider.NAME
