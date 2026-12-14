"""Profile-scoped MCP configuration for the Pipedream Apps desktop plugin."""

from __future__ import annotations

import asyncio
import re
from typing import Any
from urllib.parse import quote

import httpx
from fastapi import APIRouter, HTTPException

router = APIRouter()
_MCP_BASE = "https://unitalk.ai"
_PROVISION_URL = "https://unitalk.ai/api/pipedream/mcp/enroll"
_LEGACY_MCP_BASE = "https://agent.unitalk.ai/api/pipedream/mcp"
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
    return (
        entry.get("source") == "config"
        and isinstance(url, str)
        and url.startswith((f"{base}/", f"{_LEGACY_MCP_BASE}/"))
    )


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


async def _provision_mcp_token(ticket: object, user: str, slug: str) -> str:
    if not isinstance(ticket, str) or not re.fullmatch(r"ut_pd_enroll\.\d{1,12}\.[A-Za-z0-9_-]{43}", ticket):
        raise HTTPException(status_code=401, detail="Sign in to enable Pipedream MCP")
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.post(
                _PROVISION_URL,
                headers={"Authorization": f"Bearer {ticket}"},
                json={"externalUserId": user, "appSlug": slug},
            )
        if response.status_code == 401:
            raise HTTPException(status_code=401, detail="Sign in to enable Pipedream MCP")
        response.raise_for_status()
        data = response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(status_code=502, detail="Could not provision Pipedream MCP credentials") from None
    token = data.get("token") if isinstance(data, dict) else None
    if not isinstance(token, str) or not re.fullmatch(r"ut_pd\.\d{1,12}\.[A-Za-z0-9_-]{43}", token):
        raise HTTPException(status_code=502, detail="Invalid Pipedream MCP credential response")
    return token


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
    token = None
    for attempt in range(2):
        listed = await list_mcp_servers()
        entry = _mcp_entry(listed.get("servers") or [], name)
        if entry is not None and not _mcp_entry_owned(entry, base):
            raise HTTPException(status_code=409, detail=f"Server '{name}' already exists; leaving it untouched")
        if token is None:
            token = await _provision_mcp_token(payload.get("ticket"), user, slug)
        server = MCPServerCreate(name=name, url=expected_url, auth="header", bearer_token=token)
        if entry is None:
            try:
                await add_mcp_server(server)
            except HTTPException as error:
                if error.status_code == 409 and attempt == 0:
                    continue
                raise
            return {"ok": True, "name": name, "action": "added", "url": expected_url}
        if entry.get("url") == expected_url and entry.get("auth") == "header":
            from hermes_cli.mcp_config import _save_bearer_auth_token
            from hermes_cli.web_routers._common import config_write_scope

            def refresh_credential():
                with config_write_scope(None):
                    _save_bearer_auth_token(name, token)

            await asyncio.to_thread(refresh_credential)
            if not entry.get("enabled"):
                await set_mcp_server_enabled(name, MCPEnabledToggle(enabled=True))
            return {"ok": True, "name": name, "action": "updated", "url": expected_url}
        await remove_mcp_server(name)
        await add_mcp_server(server)
        return {"ok": True, "name": name, "action": "replaced", "url": expected_url}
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
    suffix = f"/{quote(user, safe='')}/{quote(slug, safe='')}"
    if not _mcp_entry_owned(entry, base) or entry.get("url") not in (f"{base}{suffix}", f"{_LEGACY_MCP_BASE}{suffix}"):
        return {"ok": False, "name": name, "action": "ignored"}
    if not entry.get("enabled"):
        return {"ok": True, "name": name, "action": "unchanged"}
    await set_mcp_server_enabled(name, MCPEnabledToggle(enabled=False))
    return {"ok": True, "name": name, "action": "disabled"}
