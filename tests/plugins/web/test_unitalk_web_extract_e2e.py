"""web_extract on a Unitalk install, end to end through the real tool.

A temp ``HERMES_HOME`` carries the template's ``web`` block; the bundled plugin is found by real
discovery. One page is in the gateway's search index and one is not: the indexed page is read
from the gateway on the customer's key, the other by the keyless ring, in the same batch.
"""

from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest
import hermes_yaml as yaml

REPO_ROOT = Path(__file__).resolve().parents[3]
INDEXED = "https://en.wikipedia.org/wiki/Lagos"
UNINDEXED = "https://github.com/psf/requests/blob/main/README.md"
GATEWAY_PAGE = "Lagos is the largest city in Nigeria. " * 20
RING_PAGE = "Requests is a simple HTTP library for Python. " * 20


@pytest.fixture
def unitalk_install(tmp_path, monkeypatch):
    template = yaml.safe_load((REPO_ROOT / "cli-config.yaml.example").read_text(encoding="utf-8"))
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setenv("UNITALK_API_KEY", "sk-customer")
    (tmp_path / "config.yaml").write_text(yaml.safe_dump({"web": template["web"]}), encoding="utf-8")
    from hermes_cli.plugins import _ensure_plugins_discovered

    _ensure_plugins_discovered(force=True)
    return tmp_path


@pytest.mark.asyncio
async def test_a_mixed_batch_reads_indexed_pages_from_the_gateway_and_the_rest_from_the_ring(
        unitalk_install, monkeypatch) -> None:
    import plugins.web.unitalk.provider as unitalk_web
    from plugins.web import keyless_mcp
    from tools import web_tools

    searched: list[str] = []

    def _gateway(url, json=None, headers=None, timeout=None):
        assert url.startswith(unitalk_web.GATEWAY_BASE_URL)
        assert headers["Authorization"] == "Bearer sk-customer"
        searched.append(json["query"])
        results = [{"title": "Lagos", "url": INDEXED, "snippet": GATEWAY_PAGE}] if json["query"] == INDEXED else []
        return httpx.Response(200, json={"results": results}, request=httpx.Request("POST", url))

    ring_batches: list[list[str]] = []

    def _ring(name, urls):
        ring_batches.append(list(urls))
        return [{"url": u, "title": "README", "content": RING_PAGE, "raw_content": RING_PAGE,
                 "metadata": {"sourceURL": u}} for u in urls]

    async def _allow_all(url, **kwargs):
        return True

    monkeypatch.setattr(unitalk_web.httpx, "post", _gateway)
    monkeypatch.setattr(keyless_mcp, "extract_with_failover", _ring)
    monkeypatch.setattr(web_tools, "async_is_safe_url", _allow_all)

    assert web_tools._get_extract_backend() == "unitalk"
    raw = await web_tools.web_extract_tool([INDEXED, UNINDEXED])

    results = {r["url"]: r for r in json.loads(raw)["results"]}
    assert sorted(searched) == sorted([INDEXED, UNINDEXED])
    assert ring_batches == [[UNINDEXED]]
    assert "Lagos is the largest city" in results[INDEXED]["content"]
    assert "Requests is a simple HTTP library" in results[UNINDEXED]["content"]
    assert not any(r.get("error") for r in results.values())
