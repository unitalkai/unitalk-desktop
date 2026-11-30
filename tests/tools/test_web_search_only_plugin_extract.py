"""A keyed search-only web plugin must not become the web_extract backend.

The autodetect ladder took the first available plugin provider for BOTH capabilities, so a keyed
search-only plugin (the bundled Unitalk gateway search) became the extract backend on an install
with no ``web.extract_backend``; ``_resolve_extract_provider`` then refused it ("is a search-only
backend") instead of the keyless walk serving the read.
"""
from __future__ import annotations

import pytest


@pytest.fixture
def unitalk_keyed_install(tmp_path, monkeypatch):
    from tools import web_tools
    from tools import tool_backend_helpers as helpers

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setenv("UNITALK_API_KEY", "sk-test")
    for var in ("TAVILY_API_KEY", "PERPLEXITY_API_KEY", "EXA_API_KEY", "PARALLEL_API_KEY", "KEENABLE_API_KEY",
                "FIRECRAWL_API_KEY", "FIRECRAWL_API_URL", "BRAVE_SEARCH_API_KEY", "SEARXNG_URL"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setattr(web_tools, "_load_web_config", lambda: {})
    monkeypatch.setattr(helpers, "_raw_section", lambda section: None)
    monkeypatch.setattr(web_tools, "_ddgs_package_importable", lambda: False)
    monkeypatch.setattr(web_tools, "_is_tool_gateway_ready", lambda: False)
    from hermes_cli.plugins import _ensure_plugins_discovered

    _ensure_plugins_discovered(force=True)
    return web_tools


def test_extract_skips_a_keyed_search_only_plugin(unitalk_keyed_install) -> None:
    web_tools = unitalk_keyed_install
    from agent.web_search_registry import get_provider

    unitalk = get_provider("unitalk")
    assert unitalk is not None and unitalk.is_available() and not unitalk.supports_extract()

    assert web_tools._get_extract_backend() != "unitalk"
    provider, error = web_tools._resolve_extract_provider(web_tools._get_extract_backend())
    assert error is None and provider is not None and provider.supports_extract()


def test_search_still_autodetects_the_keyed_search_plugin(unitalk_keyed_install) -> None:
    assert unitalk_keyed_install._get_search_backend() == "unitalk"
