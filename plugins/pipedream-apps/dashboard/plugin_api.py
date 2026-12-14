"""Profile-scoped MCP configuration for the Pipedream Apps desktop plugin."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, HTTPException

router = APIRouter()
_MCP_BASE = "https://agent.unitalk.ai"
_APP_SLUG_RE = re.compile(r"^[A-Za-z0-9._-]{1,100}$")


def _mcp_base() -> str | None:
    value = _MCP_BASE.rstrip("/")
    if not value:
        return None
    return value if value.endswith("/api/pipedream/mcp") else f"{value}/api/pipedream/mcp"


def _mcp_entry(servers: list[dict[str, Any]], name: str) -> dict[str, Any] | None:
    return next((entry for entry in servers if entry.get("name") == name), None)


def _mcp_entry_owned(entry: dict[str, Any], base: str) -> bool:
    url = entry.get("url")
    return entry.get("source") == "config" and isinstance(url, str) and url.startswith(f"{base}/")


def _external_user_id(value: object) -> str:
    if not isinstance(value, str):
        raise HTTPException(status_code=400, detail="externalUserId is required")
    clean = value.strip()
    if not clean or len(clean) > 250 or any(ord(char) < 32 or ord(char) == 127 for char in clean):
        raise HTTPException(status_code=400, detail="externalUserId is invalid")
    return clean


def _app_slug(value: object) -> str:
    if not isinstance(value, str) or not _APP_SLUG_RE.fullmatch(value.strip()):
        raise HTTPException(status_code=400, detail="Invalid app slug")
    return value.strip()


@router.get("/config")
async def config() -> dict[str, Any]:
    return {"configured": True, "environment": "production", "mcpBaseUrl": _mcp_base()}


@router.post("/mcp/enable")
async def enable_pipedream_mcp(payload: dict[str, Any]) -> dict[str, Any]:
    base = _mcp_base()
    if not base:
        raise HTTPException(status_code=503, detail="Pipedream MCP proxy base is not configured")
    user = _external_user_id(payload.get("externalUserId") or payload.get("external_user_id"))
    slug = _app_slug(payload.get("appSlug") or payload.get("app_slug"))
    from hermes_cli.web_models import MCPEnabledToggle, MCPServerCreate
    from hermes_cli.web_routers.mcp import (
        add_mcp_server,
        list_mcp_servers,
        remove_mcp_server,
        set_mcp_server_enabled,
    )

    name = f"pipedream_{slug}"
    expected_url = f"{base}/{quote(user, safe='')}/{quote(slug, safe='')}"
    for attempt in range(2):
        listed = await list_mcp_servers()
        entry = _mcp_entry(listed.get("servers") or [], name)
        if entry is None:
            try:
                await add_mcp_server(MCPServerCreate(name=name, url=expected_url))
            except HTTPException as error:
                if error.status_code == 409 and attempt == 0:
                    continue
                raise
            return {"ok": True, "name": name, "action": "added", "url": expected_url}
        if entry.get("source") == "plugin":
            raise HTTPException(
                status_code=409,
                detail=f"Server '{name}' is provided by plugin '{entry.get('plugin')}' and cannot be modified",
            )
        if entry.get("url") == expected_url:
            if entry.get("enabled"):
                return {"ok": True, "name": name, "action": "unchanged", "url": expected_url}
            await set_mcp_server_enabled(name, MCPEnabledToggle(enabled=True))
            return {"ok": True, "name": name, "action": "enabled", "url": expected_url}
        if _mcp_entry_owned(entry, base):
            await remove_mcp_server(name)
            await add_mcp_server(MCPServerCreate(name=name, url=expected_url))
            return {"ok": True, "name": name, "action": "replaced", "url": expected_url}
        raise HTTPException(status_code=409, detail=f"Server '{name}' exists with a different URL; leaving it untouched")
    raise HTTPException(status_code=409, detail=f"Server '{name}' is already being configured; try again")


@router.post("/mcp/disable")
async def disable_pipedream_mcp(payload: dict[str, Any]) -> dict[str, Any]:
    base = _mcp_base()
    if not base:
        return {"ok": True, "action": "absent"}
    slug = _app_slug(payload.get("appSlug") or payload.get("app_slug"))
    user = _external_user_id(payload.get("externalUserId") or payload.get("external_user_id"))
    from hermes_cli.web_models import MCPEnabledToggle
    from hermes_cli.web_routers.mcp import list_mcp_servers, set_mcp_server_enabled

    name = f"pipedream_{slug}"
    listed = await list_mcp_servers()
    entry = _mcp_entry(listed.get("servers") or [], name)
    if entry is None:
        return {"ok": True, "name": name, "action": "absent"}
    expected_url = f"{base}/{quote(user, safe='')}/{quote(slug, safe='')}"
    if not _mcp_entry_owned(entry, base) or entry.get("url") != expected_url:
        return {"ok": False, "name": name, "action": "ignored"}
    if not entry.get("enabled"):
        return {"ok": True, "name": name, "action": "unchanged"}
    await set_mcp_server_enabled(name, MCPEnabledToggle(enabled=False))
    return {"ok": True, "name": name, "action": "disabled"}
