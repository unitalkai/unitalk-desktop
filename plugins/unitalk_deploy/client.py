"""Outbound v1 HTTP transport. The origin is pinned for the lifetime of the worker."""

import base64
import json
import re
import time
from dataclasses import dataclass, field
from types import MappingProxyType
from typing import Mapping
from urllib.parse import urlsplit

import httpx

from .protocol import Target

BASE = "/api/hermes-deployments/v1"
MAX_ARTIFACT = 20 * 1024 * 1024


class ControlPlaneError(Exception):
    def __init__(self, status=0):
        super().__init__("control plane request failed")
        self.status = status


@dataclass(frozen=True)
class Session:
    token: str = field(repr=False)
    expires_at: int
    target: Target
    signing_keys: Mapping[str, bytes]


def _signing_keys(jwks):
    if not isinstance(jwks, list) or not 1 <= len(jwks) <= 8:
        raise ValueError("invalid signing key set")
    keys = {}
    for jwk in jwks:
        if not isinstance(jwk, dict):
            raise ValueError("invalid signing key")
        kid, encoded = jwk.get("kid", ""), jwk.get("x", "")
        if (jwk.get("kty") != "OKP" or jwk.get("crv") != "Ed25519" or "d" in jwk
                or not re.fullmatch(r"[A-Za-z0-9._-]{1,128}", kid) or kid in keys
                or not re.fullmatch(r"[A-Za-z0-9_-]{43}", encoded)):
            raise ValueError("invalid signing key")
        key = base64.urlsafe_b64decode(encoded + "=")
        if base64.urlsafe_b64encode(key).decode("ascii").rstrip("=") != encoded:
            raise ValueError("invalid signing key encoding")
        keys[kid] = key
    return MappingProxyType(keys)


class Client:
    def __init__(self, origin: str, *, hermes_version: str | None = None, config_key: str | None = None,
                 transport=None, clock=time.time):
        url = urlsplit(origin)
        if (url.scheme != "https" or not url.hostname or url.username is not None
                or url.path not in {"", "/"} or url.query or url.fragment or "\\" in origin):
            raise ValueError("expected a fixed HTTPS origin")
        self.http = httpx.Client(base_url=origin, follow_redirects=False, trust_env=False,
                                 timeout=10, transport=transport)
        self.clock = clock
        self.hermes_version = hermes_version
        self.config_key = config_key

    def _request(self, method, path, token, limit, *, expected, body=None):
        deadline = time.monotonic() + 45
        headers = {"Authorization": f"Bearer {token}", "Accept-Encoding": "identity"}
        if path == "/session":
            if self.hermes_version:
                headers["X-Hermes-Version"] = self.hermes_version
            if self.config_key:
                headers["X-Hermes-Config-Key"] = self.config_key
        try:
            with self.http.stream(method, BASE + path, headers=headers, json=body) as response:
                if response.status_code not in expected:
                    raise ControlPlaneError(response.status_code)
                if response.status_code == 204:
                    return b""
                if response.headers.get("content-encoding", "identity") != "identity":
                    raise ControlPlaneError()
                data = bytearray()
                chunks = (response.content,) if response.is_stream_consumed else response.iter_raw()
                for chunk in chunks:
                    if len(data) + len(chunk) > limit or time.monotonic() > deadline:
                        raise ControlPlaneError()
                    data.extend(chunk)
                return bytes(data)
        except httpx.HTTPError as exc:
            raise ControlPlaneError() from exc

    def session(self, key):
        data = self._request("POST", "/session", key, 8192, expected={200})
        try:
            value = json.loads(data)
            token, expires, target = value["access_token"], value["expires_at"], value["target"]
            keys = _signing_keys(value["signing_keys"])
            ids = target["instance_id"], target["pool_agent_id"]
            if (not re.fullmatch(r"hdep1_[a-f0-9]{64}", token) or type(expires) is not int
                    or expires <= self.clock() or not all(isinstance(x, str) and 0 < len(x) <= 256 for x in ids)):
                raise ValueError("invalid session")
        except (KeyError, TypeError, ValueError, RecursionError) as exc:
            raise ControlPlaneError() from exc
        return Session(token, expires, Target(*ids), keys)

    def claim(self, session):
        data = self._request("POST", "/jobs/claim", session.token, 70000, expected={200, 204})
        if not data:
            return None
        try:
            return json.loads(data)["job_jws"]
        except (KeyError, TypeError, ValueError, RecursionError) as exc:
            raise ControlPlaneError() from exc

    def artifact(self, session, job):
        return self._request("GET", f"/jobs/{job.job_id}/artifact", session.token,
                             MAX_ARTIFACT, expected={200})

    def result(self, session, job_id, receipt):
        self._request("POST", f"/jobs/{job_id}/result", session.token, 0, expected={204}, body=receipt)
