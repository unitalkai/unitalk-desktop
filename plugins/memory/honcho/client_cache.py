"""Per-identity Honcho client cache: cache keys and slots.

One SingletonSlot per client identity, so multi-profile processes don't pin the first
profile's workspace and bearer for every later profile. Origin-module symbols are
imported lazily so tests that monkeypatch ``client.resolve_config_path`` etc. keep
intercepting.
"""

from __future__ import annotations

import hashlib
import threading
from typing import TYPE_CHECKING

from plugins.plugin_utils import SingletonSlot

if TYPE_CHECKING:
    from .client import HonchoClientConfig

# Applied when no timeout is configured anywhere: Honcho calls run on the
# post-response path, and an uncapped call can block response delivery forever.
_DEFAULT_HTTP_TIMEOUT = 30.0

_client_slots: dict[tuple, SingletonSlot] = {}
_client_slots_lock = threading.Lock()

def _credential_fingerprint(config: HonchoClientConfig) -> str:
    """Separate cache slots when the owning profile's instance credential changes."""
    return hashlib.sha256(config.api_key.encode("utf-8")).hexdigest() if config.api_key else ""


def _client_cache_key(config: HonchoClientConfig) -> tuple:
    """Cache by profile, workspace, effective timeout and instance-credential fingerprint."""
    return ("explicit", config.host, config.workspace_id, config.base_url or "", config.environment,
            str(config.config_path) if config.config_path is not None else "",
            str(config.hermes_home) if config.hermes_home is not None else "",
            _resolve_timeout_from_sources(config), _credential_fingerprint(config))


def _slot_identity(key: tuple) -> tuple:
    """(kind, host, paths) — the part of a cache key that survives credential/timeout churn."""
    return key[0], key[1], key[5], key[6]


def _slot_for(key: tuple) -> SingletonSlot:
    """Slot for ``key``, evicting stale same-identity slots: a same (kind, host, paths) identity
    with a different credential/timeout drops the old slot so the replaced client stops being
    served; otherwise credential churn leaks one pinned client per change.

    Without eviction, credential churn leaks one pinned client per change — the gap that made #81401's
    retirement machinery inert.
    """
    identity = _slot_identity(key)
    with _client_slots_lock:
        slot = _client_slots.get(key)
        if slot is None:
            for k in [k for k in _client_slots if k != key and _slot_identity(k) == identity]:
                _client_slots.pop(k, None)
            slot = SingletonSlot()
            _client_slots[key] = slot
        return slot


def _config_yaml_timeout() -> float | None:
    """Read honcho.timeout / honcho.request_timeout via the cached config loader."""
    from .client import _resolve_optional_float

    try:
        from hermes_cli.config import load_config_readonly
        honcho_cfg = load_config_readonly().get("honcho", {})
        if isinstance(honcho_cfg, dict):
            return _resolve_optional_float(honcho_cfg.get("timeout"), honcho_cfg.get("request_timeout"))
    except Exception:
        pass
    return None


def _resolve_timeout_from_sources(config: HonchoClientConfig) -> float:
    """Mirror the build path's timeout resolution exactly: any skew makes the staleness check
    disagree with the built client forever and rebuild it on every call."""
    timeout = config.timeout
    if timeout is None:
        timeout = _config_yaml_timeout()
    return timeout if timeout is not None else _DEFAULT_HTTP_TIMEOUT
