"""Access webmail: signs the browser into Bulwark with the agent's mailbox; the password stays server-side."""
from __future__ import annotations

import importlib.util
import re
import sys
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

PLUGIN_DIR = Path(__file__).resolve().parents[1]
WEBMAIL_URL = "https://mail.unitalk.ai/"
WEBMAIL_LOGIN_URL = "https://mail.unitalk.ai/api/auth/session"
MAIL_SERVER_HOST = "emailing.unitalk.ai"
COOKIE_DOMAIN = "unitalk.ai"
_LIFETIME_ATTRS = re.compile(r";\s*(?:Domain|Expires|Max-Age)=[^;]*", re.IGNORECASE)


def _sibling(name: str):
    module_name = f"hermes_unitalk_mailbox_{name}"
    if module_name in sys.modules:
        return sys.modules[module_name]
    spec = importlib.util.spec_from_file_location(module_name, PLUGIN_DIR / f"{name}.py")
    if spec is None or spec.loader is None:
        raise ImportError(f"cannot load {name}.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    spec.loader.exec_module(module)
    return module


mailbox = _sibling("mailbox")
router = APIRouter()


def _webmail_account():
    account = mailbox.load_account()
    return account if account is not None and account.imap_host == MAIL_SERVER_HOST else None


def _serves_unitalk_domain(request: Request) -> bool:
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(",")[0]
    host = host.strip().split(":")[0].lower()
    return host.endswith(f".{COOKIE_DOMAIN}")


def _shared_cookie(set_cookie: str) -> str:
    """Bulwark's host-only cookie, scoped to the whole domain and ending with the browser session."""
    return f"{_LIFETIME_ATTRS.sub('', set_cookie).rstrip('; ')}; Domain=.{COOKIE_DOMAIN}"


@router.get("/webmail")
async def webmail_status() -> dict[str, Any]:
    account = _webmail_account()
    return {"available": account is not None, "address": account.address if account else None,
            "url": WEBMAIL_URL}


@router.post("/webmail/session")
async def webmail_session(request: Request) -> JSONResponse:
    account = _webmail_account()
    if account is None:
        raise HTTPException(status_code=404, detail="no_webmail_mailbox")
    if not _serves_unitalk_domain(request):
        return JSONResponse({"signed_in": False, "url": WEBMAIL_URL})
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            upstream = await client.post(WEBMAIL_LOGIN_URL, json={
                "username": account.address, "password": account.password,
                "serverUrl": f"https://{MAIL_SERVER_HOST}", "rememberMe": False,
            })
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="webmail_unreachable") from exc
    cookies = upstream.headers.get_list("set-cookie")
    if upstream.status_code != 200 or not cookies:
        raise HTTPException(status_code=502, detail="webmail_login_failed")
    response = JSONResponse({"signed_in": True, "url": WEBMAIL_URL})
    for cookie in cookies:
        response.headers.append("set-cookie", _shared_cookie(cookie))
    return response
