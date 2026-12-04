"""Unitalk web search and page reading: Firecrawl through the Unitalk LiteLLM gateway (sync httpx).

The gateway's LiteLLM Search API (``POST /v1/search/<tool>``) runs the search with Unitalk's
Firecrawl credential and bills the customer's own ``UNITALK_API_KEY``. Every result carries its
whole page as Markdown in ``snippet``.

The gateway exposes no Firecrawl scrape route, so ``extract`` searches for each URL and keeps only
a result whose URL is that page. Search can only return indexed pages (about 4 in 10 shared links
in live tests), so every URL it does not serve is read by the keyless ring instead; the core's own
rescue covers whole batches only, and a partial miss would otherwise reach the agent as an error.
"""

from __future__ import annotations

import logging
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Optional

import httpx

from plugins.web._common import (
    SEARCH_LIMIT_CAP, BaseWebSearchProvider, document, extract_fail, http_status_detail, keyless_extract,
    page_error, provider_env, run_extract, run_search, search_fail, search_ok, setup_schema, title_hit,
)

logger = logging.getLogger(__name__)

GATEWAY_BASE_URL = "https://llmgateway.unitalk.ai/v1"
SEARCH_TOOL = "firecrawl"
KEY_ENV = "UNITALK_API_KEY"
DESCRIPTION_CHARS = 400
# The gateway bills a search the same for 1 or 3 results; the page we want is not always first.
EXTRACT_CANDIDATES = 3
EXTRACT_WORKERS = 5
_MISSING_KEY = f"{KEY_ENV} is not set. Sign in to Unitalk or add {KEY_ENV} to .env."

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


def same_page(a: str, b: str) -> bool:
    """True when two URLs name the same page: scheme, ``www.``, case, a trailing ``/`` and the
    ``#fragment`` are ignored; the path's case and the ``?query`` are not (they pick the page)."""
    def _key(url: str) -> str:
        url = url.strip().split("#", 1)[0]
        scheme_split = url.split("://", 1)
        rest = scheme_split[-1]
        host, sep, tail = rest.partition("/")
        host = host.lower().removeprefix("www.")
        return (host + sep + tail).rstrip("/")

    return bool(a and b) and _key(a) == _key(b)


def _gateway_search(api_key: str, query: str, limit: int) -> list[dict[str, Any]]:
    response = httpx.post(
        f"{GATEWAY_BASE_URL}/search/{SEARCH_TOOL}",
        json={"query": query, "max_results": min(limit, SEARCH_LIMIT_CAP)},
        headers={"Authorization": f"Bearer {api_key}"}, timeout=60)
    if response.status_code >= 400:
        raise ValueError(http_status_detail(response))
    return [r for r in (response.json().get("results") or []) if isinstance(r, dict) and r.get("url")]


def _keyless_ring_on() -> bool:
    from plugins.web.keyless_mcp import keyless_enabled
    return keyless_enabled()


class UnitalkWebSearchProvider(BaseWebSearchProvider):
    """Search and extract provider over the Unitalk gateway."""

    NAME = "unitalk"
    DISPLAY_NAME = "Unitalk"
    KEY_ENV = KEY_ENV
    EXTRACT = True

    def search(self, query: str, limit: int = 5) -> dict[str, Any]:
        def _body() -> dict[str, Any]:
            api_key = provider_env(KEY_ENV)
            if not api_key:
                return search_fail(_MISSING_KEY)
            logger.info("Unitalk search: '%s' (limit=%d)", query, limit)
            rows = _gateway_search(api_key, query, limit)
            return search_ok([
                title_hit(r.get("title") or "", r["url"], describe(r.get("snippet")), i + 1) for i, r in enumerate(rows)])

        return run_search("Unitalk", logger, _body)

    def extract(self, urls: list[str], **kwargs: Any) -> list[dict[str, Any]]:
        def _body() -> list[dict[str, Any]]:
            api_key = provider_env(KEY_ENV)
            if not api_key:
                return extract_fail(urls, _MISSING_KEY)
            with ThreadPoolExecutor(max_workers=min(EXTRACT_WORKERS, len(urls) or 1)) as pool:
                served = list(pool.map(lambda url: self._read_via_search(api_key, url), urls))
            missed = [url for url, entry in zip(urls, served) if entry is None]
            logger.info("Unitalk extract: %d of %d URL(s) served by the gateway", len(urls) - len(missed), len(urls))
            if not missed:
                return served
            fallback = dict(zip(missed, self._read_missed(missed)))
            return [entry if entry is not None else fallback[url] for url, entry in zip(urls, served)]

        return run_extract("Unitalk", logger, urls, _body)

    @staticmethod
    def _read_via_search(api_key: str, url: str) -> Optional[dict[str, Any]]:
        """The page from a gateway search for *url*, or None when no result is that page."""
        try:
            rows = _gateway_search(api_key, url, EXTRACT_CANDIDATES)
        except (httpx.HTTPError, ValueError) as exc:  # transport, gateway HTTP >= 400, non-JSON body
            logger.warning("Unitalk extract search failed for %s: %s", url, exc)
            return None
        hit = next((r for r in rows if same_page(r["url"], url) and r.get("snippet")), None)
        if hit is None:
            logger.info("Unitalk extract miss: %s", url)
            return None
        logger.info("Unitalk extract hit: %s", url)
        return document(url, hit.get("title") or "", str(hit["snippet"]), source_url=hit["url"])

    @staticmethod
    def _read_missed(missed: list[str]) -> list[dict[str, Any]]:
        if not _keyless_ring_on():
            return [page_error(url, "Page not found through Unitalk search, and web.keyless_fallback is off.")
                    for url in missed]
        results = keyless_extract("Unitalk", "unitalk", missed, logger)
        if len(results) == len(missed):
            return results
        by_url = {r.get("url"): r for r in results}
        return [by_url.get(url) or page_error(url, "Page could not be read.") for url in missed]

    def get_setup_schema(self) -> dict[str, Any]:
        return setup_schema(
            "Unitalk", "paid", "Firecrawl web search and page reading billed to your Unitalk credits.",
            KEY_ENV, "Unitalk API key", "https://unitalk.ai",
        )
