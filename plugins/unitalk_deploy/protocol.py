"""Verification of v1 deployment jobs before any local work is attempted."""

from __future__ import annotations

import base64
import binascii
import json
import re
from dataclasses import dataclass
from types import MappingProxyType
from typing import Any, Mapping

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey


class InvalidJob(ValueError):
    """The signed job cannot be accepted."""


class UnknownSigningKey(InvalidJob):
    """The current session does not know the key that signed this job."""


@dataclass(frozen=True)
class Target:
    instance_id: str
    pool_agent_id: str


@dataclass(frozen=True)
class Package:
    kind: str
    release_id: str
    package_id: str
    version: str
    artifact_sha256: str


@dataclass(frozen=True)
class Job:
    job_id: str
    lease_id: str
    target: Target
    profile: str
    package: Package
    settings: Mapping[str, Any]
    issued_at: int
    expires_at: int


def _decode(segment: str) -> bytes:
    if not re.fullmatch(r"[A-Za-z0-9_-]+", segment):
        raise InvalidJob("invalid JWS encoding")
    try:
        decoded = base64.urlsafe_b64decode(segment + "=" * (-len(segment) % 4))
    except (ValueError, binascii.Error) as exc:
        raise InvalidJob("invalid JWS encoding") from exc
    if base64.urlsafe_b64encode(decoded).rstrip(b"=").decode("ascii") != segment:
        raise InvalidJob("noncanonical JWS encoding")
    return decoded


def _object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result = {}
    for key, value in pairs:
        if key in result:
            raise InvalidJob("duplicate JSON field")
        result[key] = value
    return result


def _invalid_constant(_value: str) -> None:
    raise InvalidJob("invalid JSON number")


def _json(data: bytes) -> dict[str, Any]:
    try:
        value = json.loads(data.decode("utf-8"), object_pairs_hook=_object,
                           parse_constant=_invalid_constant)
    except (UnicodeDecodeError, ValueError, RecursionError) as exc:
        raise InvalidJob("invalid JSON") from exc
    if not isinstance(value, dict):
        raise InvalidJob("expected JSON object")
    return value


def _text(data: Mapping[str, Any], name: str) -> str:
    value = data.get(name)
    if not isinstance(value, str) or not value or len(value) > 256 or any(ord(c) < 32 for c in value):
        raise InvalidJob("invalid job field")
    return value


def _freeze(value: Any) -> Any:
    if isinstance(value, dict):
        return MappingProxyType({k: _freeze(v) for k, v in value.items()})
    if isinstance(value, list):
        return tuple(_freeze(v) for v in value)
    return value


def verify_job(compact: str, trusted_keys: Mapping[str, bytes], target: Target, *, now: int) -> Job:
    """Authenticate a compact Ed25519 JWS and bind it to the authenticated session.

    Public keys are raw 32-byte Ed25519 keys from trusted worker configuration,
    not from the job. Package-specific settings still require installer validation.
    """
    if not isinstance(compact, str) or len(compact) > 65536:
        raise InvalidJob("invalid JWS")
    parts = compact.split(".")
    if len(parts) != 3:
        raise InvalidJob("invalid JWS")
    header = _json(_decode(parts[0]))
    if set(header) - {"alg", "kid", "typ"} or header.get("alg") != "EdDSA":
        raise InvalidJob("unsupported JWS header")
    kid = _text(header, "kid")
    key = trusted_keys.get(kid)
    if not isinstance(key, bytes) or len(key) != 32:
        raise UnknownSigningKey("unknown signing key")
    try:
        Ed25519PublicKey.from_public_bytes(key).verify(
            _decode(parts[2]), f"{parts[0]}.{parts[1]}".encode("ascii")
        )
    except InvalidSignature as exc:
        raise InvalidJob("invalid signature") from exc
    payload = _json(_decode(parts[1]))
    if type(payload.get("v")) is not int or payload["v"] != 1:
        raise InvalidJob("unsupported job version")
    if payload.get("aud") != "unitalk-hermes-deployment-worker":
        raise InvalidJob("invalid audience")
    issued, expires = payload.get("iat"), payload.get("exp")
    if type(issued) is not int or type(expires) is not int or issued > now or expires <= now or issued >= expires:
        raise InvalidJob("invalid job lifetime")
    target_data, package_data, settings = payload.get("target"), payload.get("package"), payload.get("settings")
    if not isinstance(target_data, dict) or not isinstance(package_data, dict) or not isinstance(settings, dict):
        raise InvalidJob("invalid job structure")
    job_target = Target(_text(target_data, "instance_id"), _text(target_data, "pool_agent_id"))
    if job_target != target:
        raise InvalidJob("target mismatch")
    kind = _text(package_data, "kind")
    digest = _text(package_data, "artifact_sha256")
    if kind not in {"profile", "skill"} or not re.fullmatch(r"[0-9a-f]{64}", digest):
        raise InvalidJob("invalid package")
    package = Package(kind, _text(package_data, "release_id"), _text(package_data, "package_id"),
                      _text(package_data, "version"), digest)
    job_id = _text(payload, "job_id")
    lease_id = _text(payload, "lease_id")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", job_id):
        raise InvalidJob("invalid job id")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", lease_id):
        raise InvalidJob("invalid lease id")
    if not re.fullmatch(r"[a-z0-9][a-zA-Z0-9._+@-]{0,199}", package.release_id):
        raise InvalidJob("invalid release id")
    try:
        frozen_settings = _freeze(settings)
    except RecursionError as exc:
        raise InvalidJob("settings too deeply nested") from exc
    return Job(job_id, lease_id, job_target, _text(payload, "profile"),
               package, frozen_settings, issued, expires)
