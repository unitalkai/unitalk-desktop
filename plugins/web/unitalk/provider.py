"""Unitalk web search: Firecrawl through the Unitalk LiteLLM gateway (sync httpx).

The gateway's LiteLLM Search API (``POST /v1/search/<tool>``) runs the search with Unitalk's
Firecrawl credential and bills the customer's own ``UNITALK_API_KEY``. Search only: the gateway
exposes no Firecrawl scrape route, so ``web_extract`` keeps its own backend.
"""

from __future__ import annotations

import logging
import re
from typing import Any

import httpx

from plugins.web._common import (
    SEARCH_LIMIT_CAP, BaseWebSearchProvider, http_status_detail, provider_env, run_search, search_fail, search_ok,
    setup_schema, title_hit,
)

logger = logging.getLogger(__name__)

GATEWAY_BASE_URL = "https://llmgateway.unitalk.ai/v1"
SEARCH_TOOL = "firecrawl"
KEY_ENV = "UNITALK_API_KEY"
DESCRIPTION_CHARS = 400

_MD_IMAGE = re.compile(r"!\[[^\]]*\]\([^)]*\)")
_MD_LINK = re.compile(r"\[([^\]]*)\]\([^)]*\)")
_MD_NOISE = re.compile(r"[#*_`>|\\]+")


def describe(snippet: Any) -> str:
    """A short plain-text description. The gateway's Firecrawl search returns each result's whole
    page as Markdown in ``snippet``; handing the agent that per hit floods its context."""
    text = _MD_LINK.sub(r"\1", _MD_IMAGE.sub(" ", str(snippet or "")))
    text = " ".join(_MD_NOISE.sub(" ", text).split())
    if len(text) <= DESCRIPTION_CHARS:
        return text
    return text[:DESCRIPTION_CHARS].rsplit(" ", 1)[0] + "…"


class UnitalkWebSearchProvider(BaseWebSearchProvider):
    """Search-only provider over the Unitalk gateway."""

    NAME = "unitalk"
    DISPLAY_NAME = "Unitalk"
    KEY_ENV = KEY_ENV

    def search(self, query: str, limit: int = 5) -> dict[str, Any]:
        def _body() -> dict[str, Any]:
            api_key = provider_env(KEY_ENV)
            if not api_key:
                return search_fail(f"{KEY_ENV} is not set. Sign in to Unitalk or add {KEY_ENV} to .env.")
            logger.info("Unitalk search: '%s' (limit=%d)", query, limit)
            response = httpx.post(
                f"{GATEWAY_BASE_URL}/search/{SEARCH_TOOL}",
                json={"query": query, "max_results": min(limit, SEARCH_LIMIT_CAP)},
                headers={"Authorization": f"Bearer {api_key}"}, timeout=60)
            if response.status_code >= 400:
                raise ValueError(http_status_detail(response))
            rows = [r for r in (response.json().get("results") or []) if isinstance(r, dict) and r.get("url")]
            return search_ok([
                title_hit(r.get("title") or "", r["url"], describe(r.get("snippet")), i + 1) for i, r in enumerate(rows)])

        return run_search("Unitalk", logger, _body)

    def get_setup_schema(self) -> dict[str, Any]:
        return setup_schema(
            "Unitalk", "paid", "Firecrawl web search billed to your Unitalk credits (search only).",
            KEY_ENV, "Unitalk API key", "https://unitalk.ai",
        )
