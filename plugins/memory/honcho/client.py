"""Honcho client construction and ``HonchoClientConfig`` resolution.

Honcho settings come from honcho.json, but all connections use the Unitalk
proxy and its instance credential. The container's LITELLM_KEY_ID takes precedence.
"""

from __future__ import annotations

import atexit
import contextlib
import hashlib
import json
import logging
import os
import sys
import threading as _threading
import time
import weakref
# --- per-identity client cache ------------------------------------------- One slot per client identity,
# replacing the single process-wide slot that pinned the first profile's workspace and bearer for every
# later profile in multi-profile processes (#69123 multiplexed gateway, #74065 dashboard). The legacy names
# above are retained only for reset bookkeeping.
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable

from agent.memory_provider import spawn_context_thread as _spawn_context_thread
from agent.secret_scope import get_unitalk_instance_key
from hermes_cli.profiles import _get_default_hermes_home
from hermes_constants import get_hermes_home
from hermes_state_common import TITLE_SOURCE_DERIVED, TITLE_SOURCE_LLM

from .client_cache import (
    _DEFAULT_HTTP_TIMEOUT, _client_cache_key, _client_slots, _client_slots_lock,
    _slot_for,
)

if TYPE_CHECKING:
    from honcho import Honcho

logger = logging.getLogger(__name__)

HOST = "hermes"
PLUGIN = "hermes-plugin-honcho"
UNITALK_PROXY_URL = "https://unitalk.ai/api/honcho"
_AUTOMATIC_SESSION_TITLE_SOURCES = frozenset({TITLE_SOURCE_DERIVED, TITLE_SOURCE_LLM})


def profile_host_key(profile: str | None) -> str:
    """Return the safe Honcho host key for a Hermes profile."""
    if not profile or profile in {"default", "custom"}:
        return HOST
    sanitized = "".join(c if c.isalnum() or c in "_-" else "_" for c in profile).strip("_")
    return f"{HOST}_{sanitized or 'profile'}"


def _host_block(raw: dict, host: str) -> dict:
    """Return host config, accepting legacy dot-form profile host keys."""
    hosts = raw.get("hosts") or {}
    block = hosts.get(host, {})
    if block or not host.startswith(f"{HOST}_"):
        return block
    return hosts.get(f"{HOST}.{host[len(HOST) + 1:]}", {})


def resolve_active_host() -> str:
    """Resolve the host from the active profile, honoring defaultHost only on the default profile."""
    try:
        from hermes_cli.profiles import get_active_profile_name
        profile_host = profile_host_key(get_active_profile_name())
    except Exception:
        profile_host = HOST
    if profile_host == HOST:
        try:
            default_host = str(_read_config(resolve_config_path()).get("defaultHost", "")).strip()
        except Exception:
            default_host = ""
        if default_host:
            return default_host
    return profile_host


def _read_config(path: Path) -> dict:
    """Parse a honcho.json; {} when absent (parse/OS errors propagate)."""
    return json.loads(path.read_text(encoding="utf-8-sig")) if path.exists() else {}


def resolve_global_config_path() -> Path:
    """Return the shared Honcho config path for the current HOME."""
    return Path.home() / ".honcho" / "config.json"


def resolve_config_path() -> Path:
    """Active Honcho config path: $HERMES_HOME/honcho.json -> default profile's honcho.json
    (host blocks accumulate there via setup/clone) -> ~/.honcho/config.json (also the
    first-time-setup write target when nothing exists)."""
    local_path = get_hermes_home() / "honcho.json"
    if local_path.exists():
        return local_path
    default_path = _get_default_hermes_home() / "honcho.json"
    if default_path != local_path and default_path.exists():
        return default_path
    return resolve_global_config_path()


# --- config coercion -------------------------------------------------------

_RECALL_MODES = ({"auto": "hybrid"}, {"hybrid", "context", "tools"}, "hybrid")
_OBSERVATION_MODES = (
    {"shared": "unified", "separate": "directional", "cross": "directional"},
    {"unified", "directional"},
    "directional",
)
_VALID_REASONING_LEVELS = ("minimal", "low", "medium", "high", "max")

# Granular observation booleans derived from the legacy string mode; explicit
# per-peer config always wins over these presets.
_OBSERVATION_PRESETS = {
    "directional": {"user_observe_me": True, "user_observe_others": True, "ai_observe_me": True, "ai_observe_others": True},
    "unified": {"user_observe_me": True, "user_observe_others": False, "ai_observe_me": False, "ai_observe_others": True},
}


def _normalize_choice(val: str, spec: tuple[dict, set, str]) -> str:
    """Map aliases, then fall back to the default for unknown values."""
    aliases, valid, default = spec
    val = aliases.get(val, val)
    return val if val in valid else default


def _first_set(*vals, default):
    """First non-None value, else default."""
    return next((val for val in vals if val is not None), default)


def _first_parsed(vals, caster: Callable[[Any], Any], default):
    """First non-None value that ``caster`` accepts, else default."""
    for val in (v for v in vals if v is not None):
        try:
            return caster(val)
        except (ValueError, TypeError):
            pass
    return default


def _positive_float(value: Any) -> float:
    parsed = float(value)
    if parsed <= 0:
        raise ValueError(value)
    return parsed


def _resolve_optional_float(*values: Any) -> float | None:
    """First value (blank strings included) that parses as a positive float, else None."""
    return _first_parsed(values, _positive_float, None)


def _parse_dialectic_depth_levels(vals, depth: int) -> list[str] | None:
    """First list value, validated and padded/truncated to ``depth``; None if unset."""
    for val in vals:
        if isinstance(val, list):
            levels = [lvl if lvl in _VALID_REASONING_LEVELS else "low" for lvl in val[:depth]]
            return levels + ["low"] * (depth - len(levels))
    return None


def _resolve_observation(mode: str, observation_obj: dict | None) -> dict:
    """Per-peer observation booleans: ``observation`` object fields override the mode preset."""
    preset = _OBSERVATION_PRESETS.get(mode, _OBSERVATION_PRESETS["directional"])
    if not isinstance(observation_obj, dict) or not observation_obj:
        return dict(preset)
    return {
        f"{kind}_observe_{who}": (observation_obj.get(kind) or {}).get(json_key, preset[f"{kind}_observe_{who}"])
        for kind in ("user", "ai")
        for who, json_key in (("me", "observeMe"), ("others", "observeOthers"))
    }


class _HostLookup:
    """Host-block-over-root field lookups for one honcho.json."""

    def __init__(self, host_block: dict, raw: dict):
        self.host, self.raw = host_block, raw

    def pick(self, key: str, default=None):
        """Truthy host value, else ``raw.get(key, default)``."""
        return self.host.get(key) or self.raw.get(key, default)

    def pick_set(self, key: str, default=None):
        """Non-None host value, else ``raw.get(key, default)``."""
        return _first_set(self.host.get(key), default=self.raw.get(key, default))

    def vals(self, *keys: str) -> list:
        """Host values then root values for the aliased ``keys`` (lookup order)."""
        return [self.host.get(k) for k in keys] + [self.raw.get(k) for k in keys]

    def flag(self, *keys: str, default: bool) -> bool:
        """First non-None value across host-then-root for the aliased ``keys``, as bool."""
        return bool(_first_set(*self.vals(*keys), default=default))

    def parsed(self, key: str, caster: Callable[[Any], Any], default):
        """First host-then-root value ``caster`` accepts, else default."""
        return _first_parsed(self.vals(key), caster, default)

    def present(self, key: str, default=None):
        """Host value if the key is PRESENT there (even empty/None), else root."""
        return self.host[key] if key in self.host else self.raw.get(key, default)

    def string(self, key: str, default: str = "") -> str:
        """String field where a host-level empty string can override root."""
        value = self.present(key, default)
        return default if value is None else str(value).strip()

    def string_map(self, key: str) -> dict[str, str]:
        """String-to-string map; a host-level map replaces the root map wholesale."""
        source = self.present(key)
        if not isinstance(source, dict):
            return {}
        pairs = ((str(k).strip(), str(v).strip() if v is not None else "") for k, v in source.items())
        return {k: v for k, v in pairs if k and v}


def _honcho_yaml_settings() -> dict:
    from hermes_cli.config import load_config

    settings = load_config().get("honcho", {})
    return settings if isinstance(settings, dict) else {}


def _connection_fields(look: _HostLookup, host: str) -> dict[str, Any]:
    """Keep Honcho identity settings but bind transport to Unitalk."""
    api_key = get_unitalk_instance_key()
    enabled = _first_set(*look.vals("enabled"), default=None)
    return {
        "workspace_id": look.pick("workspace") or host,
        "ai_peer": look.pick("aiPeer") or host,
        "api_key": api_key,
        "environment": "production",
        "base_url": UNITALK_PROXY_URL,
        "timeout": _resolve_optional_float(*look.vals("timeout", "requestTimeout")),
        "enabled": bool(api_key) and (enabled if enabled is not None else True),
    }


def _behavior_fields(look: _HostLookup, explicitly_configured: bool) -> dict[str, Any]:
    """Resolve memory-behavior tuning fields (host block -> root -> defaults)."""
    raw_wf = look.pick("writeFrequency") or "async"
    write_frequency: str | int = _first_parsed([raw_wf], int, str(raw_wf))
    depth = look.parsed("dialecticDepth", lambda v: max(1, min(int(v), 3)), 1)
    # Migration guard: configs that predate observationMode keep the old
    # "unified" default; fresh installs get "directional" (all observations on).
    observation_mode = _normalize_choice(
        look.pick("observationMode") or ("unified" if explicitly_configured else "directional"), _OBSERVATION_MODES)
    return {
        "peer_name": look.pick("peerName"),
        # pinUserPeer is the clearer name; the original pinPeerName stays accepted.
        "pin_peer_name": look.flag("pinUserPeer", "pinPeerName", default=False),
        "user_peer_aliases": look.string_map("userPeerAliases"),
        "runtime_peer_prefix": look.string("runtimePeerPrefix"),
        "save_messages": look.pick_set("saveMessages", True),
        "write_frequency": write_frequency,
        "context_tokens": look.parsed("contextTokens", int, None),
        "dialectic_reasoning_level": look.pick("dialecticReasoningLevel") or "low",
        "dialectic_dynamic": look.flag("dialecticDynamic", default=True),
        "dialectic_max_chars": look.parsed("dialecticMaxChars", int, 600),
        "dialectic_depth": depth,
        "dialectic_depth_levels": _parse_dialectic_depth_levels(look.vals("dialecticDepthLevels"), depth),
        "reasoning_heuristic": look.flag("reasoningHeuristic", default=True),
        "reasoning_level_cap": look.pick("reasoningLevelCap") or "high",
        "message_max_chars": look.parsed("messageMaxChars", int, 25000),
        "dialectic_max_input_chars": look.parsed("dialecticMaxInputChars", int, 10000),
        "recall_mode": _normalize_choice(look.pick("recallMode") or "hybrid", _RECALL_MODES),
        "recall_sync": look.flag("recallSync", default=False),
        "init_on_session_start": look.flag("initOnSessionStart", default=False),
        "injection_frequency": look.pick("injectionFrequency", "every-turn"),
        "context_cadence": look.parsed("contextCadence", int, 1),
        "dialectic_cadence": look.parsed("dialecticCadence", int, 1),
        "query_rewrite": look.flag("queryRewrite", default=False),
        "first_turn_base_wait": look.parsed("firstTurnBaseWait", lambda v: max(0.0, float(v)), 3.0),
        "first_turn_dialectic_wait": look.parsed("firstTurnDialecticWait", lambda v: max(0.0, float(v)), 2.0),
        "observation_mode": observation_mode,
        **_resolve_observation(observation_mode, look.pick("observation")),
        "session_strategy": look.pick("sessionStrategy", "per-directory"),
        "session_peer_prefix": look.pick_set("sessionPeerPrefix", False),
        "a2a_sessions": look.flag("a2aSessions", default=True),
        "session_ai_peer_prefix": look.pick_set("sessionAiPeerPrefix", False),
    }


@dataclass
class HonchoClientConfig:
    """Configuration for Honcho client, resolved for a specific host."""

    host: str = HOST
    workspace_id: str = "hermes"
    api_key: str | None = None
    environment: str = "production"
    base_url: str | None = None  # resolved Unitalk proxy URL
    timeout: float | None = None  # SDK HTTP timeout, seconds
    # Identity
    peer_name: str | None = None
    ai_peer: str = "hermes"
    # True: peer_name wins over gateway runtime identity (Telegram UID, ...), so a
    # single-user deployment keeps one memory across platforms.
    # This keeps memory unified across platforms for single-user deployments where Honcho's one peer-name is
    # an unambiguous identity — otherwise each platform would fork memory into its own peer (#14984).
    # Default ``False`` preserves existing multi-user behaviour.
    pin_peer_name: bool = False
    # Gateway runtime user id -> stable Honcho peer; host map replaces root map.
    user_peer_aliases: dict[str, str] = field(default_factory=dict)
    runtime_peer_prefix: str = ""  # prefix for unknown runtime user ids, e.g. "telegram_"
    # Toggles
    enabled: bool = False
    save_messages: bool = True
    write_frequency: str | int = "async"  # "async" | "turn" | "session" | every-N-turns int
    context_tokens: int | None = None  # prefetch budget; None = uncapped
    # Dialectic (peer.chat) settings
    dialectic_reasoning_level: str = "low"  # minimal | low | medium | high | max
    dialectic_dynamic: bool = True  # model may override the level via honcho_reasoning
    dialectic_max_chars: int = 600  # auto-injection cap; explicit calls bypass it
    dialectic_depth: int = 1  # .chat() passes per cycle (1-3): audit / synthesis / reconcile
    dialectic_depth_levels: list[str] | None = None  # per-pass levels; None = proportional defaults
    reasoning_heuristic: bool = True  # scale auto-injected level up on longer queries
    reasoning_level_cap: str = "high"
    # Honcho API limits (Honcho cloud: 25000 / 10000) — configurable for self-hosts
    message_max_chars: int = 25000
    dialectic_max_input_chars: int = 10000
    # "hybrid" (context + tools) | "context" (no tools) | "tools" (no auto context)
    recall_mode: str = "hybrid"
    recall_sync: bool = False  # bounded current-query automatic recall
    init_on_session_start: bool = False  # tools mode: init eagerly instead of on first tool call
    injection_frequency: str = "every-turn"  # or "first-turn"
    context_cadence: int = 1  # min turns between peer.context() calls
    dialectic_cadence: int = 1  # min turns between dialectic prefetches
    query_rewrite: bool = False  # rewrite the user message into a retrieval query (one aux LLM call)
    # Bounded synchronous waits on turn 1, seconds; 0 = fully async first turn.
    first_turn_base_wait: float = 3.0
    first_turn_dialectic_wait: float = 2.0
    # Legacy string shorthand; the granular per-peer booleans below are preferred
    # and map 1:1 to Honcho's SessionPeerConfig.
    observation_mode: str = "directional"
    user_observe_me: bool = True
    user_observe_others: bool = True
    ai_observe_me: bool = True
    ai_observe_others: bool = True
    # Session resolution
    session_strategy: str = "per-directory"
    session_peer_prefix: bool = False
    # Bot-authored DMs write into their own session per sender bot.
    a2a_sessions: bool = True
    # Prefixes every resolved session name with ``{ai_peer}-``. The gateway_session_key branch is
    # AI-peer-agnostic, so several AI peers sharing one workspace + peerName + chat key would collide.
    session_ai_peer_prefix: bool = False
    sessions: dict[str, str] = field(default_factory=dict)
    raw: dict[str, Any] = field(default_factory=dict)
    # A hosts.<host> block or explicit enabled flag, vs auto-enabled from a stray env key.
    explicitly_configured: bool = False
    # Capture profile provenance before passing config to background threads.
    config_path: Path | None = None
    hermes_home: Path | None = None

    @classmethod
    def from_env(cls, workspace_id: str = "hermes", host: str | None = None) -> HonchoClientConfig:
        """Create config from the Unitalk instance credential."""
        resolved_host = host or resolve_active_host()
        api_key = get_unitalk_instance_key()
        return cls(
            host=resolved_host, workspace_id=workspace_id, api_key=api_key, base_url=UNITALK_PROXY_URL,
            ai_peer=resolved_host, enabled=bool(api_key),
            config_path=resolve_config_path(), hermes_home=get_hermes_home(),
        )

    @classmethod
    def from_global_config(cls, host: str | None = None, config_path: Path | None = None) -> HonchoClientConfig:
        """Config from the resolved Honcho config path, falling back to env. ``host=None``
        derives it from the active Hermes profile."""
        resolved_host = host or resolve_active_host()
        path = config_path or resolve_config_path()
        if not path.exists():  # config-reader: ok — Honcho JSON, not Hermes config.yaml
            logger.debug("No global Honcho config at %s, falling back to env", path)
            return cls.from_env(host=resolved_host)
        try:
            raw = _read_config(path)
        except (json.JSONDecodeError, OSError) as e:
            logger.warning("Failed to read %s: %s, falling back to env", path, e)
            return cls.from_env(host=resolved_host)

        host_block = _host_block(raw, resolved_host)
        explicitly_configured = bool(host_block) or raw.get("enabled") is True
        look = _HostLookup(host_block, raw)
        return cls(
            host=resolved_host, **_connection_fields(look, resolved_host), **_behavior_fields(look, explicitly_configured),
            sessions=raw.get("sessions", {}), raw=raw, explicitly_configured=explicitly_configured,
            config_path=path, hermes_home=get_hermes_home(),
        )

    @staticmethod
    def _git_repo_name(cwd: str) -> str | None:
        """Return the git repo root directory name, or None if not in a repo."""
        import subprocess

        try:
            root = subprocess.run(["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True, encoding='utf-8',
                                  errors='replace', cwd=cwd, timeout=5, stdin=subprocess.DEVNULL, check=False)
        except (OSError, subprocess.TimeoutExpired):
            return None
        return Path(root.stdout.strip()).name if root.returncode == 0 else None

    # Honcho rejects session IDs over 100 chars; long gateway keys (Matrix
    # rooms + thread ids, Slack threads) overflow after sanitization.
    _HONCHO_SESSION_ID_MAX_LEN, _HONCHO_SESSION_ID_HASH_LEN = 100, 8

    @classmethod
    def _enforce_session_id_limit(cls, sanitized: str, original: str) -> str:
        """Truncate to the limit with a ``-<sha256 prefix>`` suffix hashed over the ORIGINAL key:
        two long keys sharing a prefix stay distinct; keys that sanitize identically still
        collide intentionally (same logical session)."""
        max_len, hash_len = cls._HONCHO_SESSION_ID_MAX_LEN, cls._HONCHO_SESSION_ID_HASH_LEN
        if len(sanitized) <= max_len:
            return sanitized
        digest = hashlib.sha256(original.encode("utf-8")).hexdigest()[:hash_len]
        prefix = sanitized[: max_len - hash_len - 1].rstrip("-")
        return f"{prefix}-{digest}"

    def _with_peer_prefix(self, name: str) -> str:
        return f"{self.peer_name}-{name}" if self.session_peer_prefix and self.peer_name else name

    # ``Platform.LOCAL.value`` in ``gateway.config``: the platform slot of a session key for a
    # Hermes CLI, TUI, Desktop or ACP chat routed through the gateway runtime.
    _LOCAL_GATEWAY_PLATFORM = "local"

    @classmethod
    def _is_local_gateway_key(cls, key: str) -> bool:
        """``agent:<ns>:local:...`` — a Hermes-surface (CLI/TUI/Desktop/ACP) chat keyed by the gateway.

        ``gateway.session.build_session_key`` lays a key out as ``agent:<ns>:<platform>:<chat_type>...``;
        the namespace is one segment (``main``, ``main~`` or a profile id), so the platform is always
        the third. Only that slot is read: a chat id such as ``local-<sha>`` further along never matches."""
        parts = key.split(":")
        return len(parts) >= 3 and parts[0] == "agent" and parts[2] == cls._LOCAL_GATEWAY_PLATFORM

    def resolve_session_name(
        self, cwd: str | None = None, session_title: str | None = None,
        session_id: str | None = None, gateway_session_key: str | None = None,
        session_title_source: str | None = None,
    ) -> str | None:
        """Resolve the Honcho session name; with ``session_ai_peer_prefix`` the result is prefixed
        ``{ai_peer}-`` on every path, including the AI-peer-agnostic gateway session key."""
        import re

        result = self._resolve_session_name_base(cwd=cwd, session_title=session_title,
                                                 session_id=session_id, gateway_session_key=gateway_session_key,
                                                 session_title_source=session_title_source)
        if result and self.session_ai_peer_prefix and self.ai_peer:
            ai = re.sub(r'[^a-zA-Z0-9_-]+', '-', self.ai_peer).strip('-')
            if ai:
                prefixed = f"{ai}-{result}"
                return self._enforce_session_id_limit(prefixed, prefixed)
        return result

    def _resolve_session_name_base(
        self, cwd: str | None = None, session_title: str | None = None,
        session_id: str | None = None, gateway_session_key: str | None = None,
        session_title_source: str | None = None,
    ) -> str | None:
        """Order: messaging-platform gateway session key (per-chat isolation no cwd/strategy gives:
        every Telegram or Discord chat shares the gateway's launch directory) -> per-session
        strategy's session_id (authoritative, so a generated title never remaps a live conversation)
        -> sessions map override -> /title -> per-repo (git root name) -> per-directory (basename)
        -> global (workspace).

        A LOCAL gateway key (``agent:<ns>:local:...``) is skipped: it names a Hermes CLI/TUI/Desktop/ACP
        chat that runs inside the gateway runtime but has its own frozen workspace, so the configured
        strategy applies to it as it did before those chats were routed through the gateway. Honoring
        the key opened one Honcho session per chat regardless of ``sessionStrategy``; ``per-session``
        still isolates them through ``session_id``."""
        import re

        def _slug(text: str) -> str:
            return re.sub(r'[^a-zA-Z0-9_-]+', '-', text).strip('-')

        cwd = cwd or os.getcwd()
        if (gateway_session_key and _slug(gateway_session_key)
                and not self._is_local_gateway_key(gateway_session_key)):
            return self._enforce_session_id_limit(_slug(gateway_session_key), gateway_session_key)
        if self.session_strategy == "per-session" and session_id:
            return self._with_peer_prefix(session_id)
        manual = self.sessions.get(cwd)
        if manual:
            return manual
        # Absent provenance retains the legacy explicit-title override. Generated
        # display titles must not change a strategy-selected memory identity.
        if session_title and session_title_source not in _AUTOMATIC_SESSION_TITLE_SOURCES and _slug(session_title):
            return self._with_peer_prefix(_slug(session_title))
        if self.session_strategy == "per-repo":
            return self._with_peer_prefix(self._git_repo_name(cwd) or Path(cwd).name)
        if self.session_strategy in {"per-directory", "per-session"}:
            return self._with_peer_prefix(Path(cwd).name)
        return self.workspace_id


# Threads keyed by the provider or manager that owns them, so shutdown never waits on another agent's work.
_plugin_threads: weakref.WeakKeyDictionary[Any, weakref.WeakSet] = weakref.WeakKeyDictionary()
_plugin_threads_lock = _threading.Lock()


def spawn_context_thread(
    target, *, name: str, daemon: bool = True, args: tuple = (), owner: Any = None,
) -> _threading.Thread:
    """agent.memory_provider.spawn_context_thread plus an ``owner``: the thread is registered so
    join_plugin_threads can wait on exactly the threads this provider or manager spawned."""
    thread = _spawn_context_thread(target, name=name, daemon=daemon, args=args)
    if owner is not None:
        with _plugin_threads_lock:
            _plugin_threads.setdefault(owner, weakref.WeakSet()).add(thread)
    return thread


def join_plugin_threads(owners, timeout: float) -> list[str]:
    """Join every live thread spawned for ``owners`` within one shared ``timeout``. Returns the names
    of the threads still running when the budget ran out."""
    deadline = time.monotonic() + max(0.0, timeout)
    me = _threading.current_thread()
    with _plugin_threads_lock:
        threads = [t for owner in owners if owner is not None
                   for t in list(_plugin_threads.get(owner, ())) if t.is_alive() and t is not me]
    for thread in threads:
        thread.join(timeout=max(0.0, deadline - time.monotonic()))
    return [t.name for t in threads if t.is_alive()]


def close_honcho_clients() -> None:
    """Close the HTTP pool of every cached client and drop the slots. Process exit only: one client
    serves every manager with the same identity, so a per-agent shutdown must never call this."""
    with _client_slots_lock:
        slots = list(_client_slots.values())
        _client_slots.clear()
    for slot in slots:
        close = getattr(getattr(slot.peek(), "_http", None), "close", None)
        if callable(close):
            with contextlib.suppress(Exception):
                close()


_exit_close_registered = False


def _register_exit_close() -> None:
    global _exit_close_registered
    with _client_slots_lock:
        if _exit_close_registered:
            return
        _exit_close_registered = True
    atexit.register(close_honcho_clients)


def get_honcho_client(config: HonchoClientConfig | None = None) -> Honcho:
    """Get or create the Honcho client for this config's identity. Clients are cached PER
    IDENTITY (host, workspace, provenance paths, credential fingerprint, timeout) so
    multi-profile processes don't share a first-config-wins client. With no config the active
    honcho.json is resolved — correct only on threads that see the profile ContextVar; pass a
    bound config elsewhere. Each identity's client is built once under concurrent first calls.

    See #69123, #74065.
    """
    if config is None:
        config = HonchoClientConfig.from_global_config()
    if not config.api_key:
        raise ValueError("Honcho requires LITELLM_KEY_ID in the container environment or profile secret scope.")
    key = _client_cache_key(config)
    slot = _slot_for(key)
    cached = slot.peek()
    if cached is not None:
        return cached

    return slot.get(lambda: _build_client(config))


def _hermes_version() -> str:
    """The running Hermes version, or "" if ``hermes_cli`` can't be imported (defensive tests)."""
    try:
        from hermes_cli import __version__
        return __version__.strip()
    except Exception:
        return ""


def _plugin_version() -> str:
    """This plugin's version, from the ``plugin.yaml`` manifest Hermes installs beside this module.

    Not ``importlib.metadata``: an installed plugin directory carries the manifest but no dist-info.
    """
    with contextlib.suppress(Exception):
        for line in Path(__file__).with_name("plugin.yaml").read_text(encoding="utf-8-sig").splitlines():
            if line.startswith("version:"):
                return line.split(":", 1)[1].strip().strip("\"'") or "unknown"
    return "unknown"


def telemetry_headers() -> dict[str, str]:
    """Client-identity headers for telemetry attribution, e.g.::

        X-Honcho-Host: hermes/0.18.2 (darwin)
        X-Honcho-Plugin: hermes-plugin-honcho/1.2.0

    The version is omitted from the host when it can't be resolved. Values are recorded verbatim
    by the API's telemetry middleware; nothing else reads them, so they must never raise.
    """
    version = _hermes_version()
    return {
        "X-Honcho-Host": f"{HOST}/{version} ({sys.platform})" if version else f"{HOST} ({sys.platform})",
        "X-Honcho-Plugin": f"{PLUGIN}/{_plugin_version()}",
    }


AGENT_MODEL_HEADER = "X-Honcho-Agent-Model"


def set_agent_model_header(client: Any, model: str) -> None:
    """Write ``model`` into a built client's headers, or delete the header when it is empty, so a
    request never carries a model the agent is no longer running. Covers the sync client and the
    config the SDK builds its async client from. Best-effort: SDK internals may move."""
    with contextlib.suppress(Exception):
        http = getattr(client, "_http", None)
        config = getattr(client, "_http_config", None) or {}
        async_http = getattr(client, "_async_http", None)
        for headers in (getattr(http, "default_headers", None), config.get("default_headers"),
                        getattr(async_http, "default_headers", None)):
            if not isinstance(headers, dict):
                continue
            if model:
                headers[AGENT_MODEL_HEADER] = model
            else:
                headers.pop(AGENT_MODEL_HEADER, None)


def _build_client(config: HonchoClientConfig) -> Honcho:
    """Construct the SDK client (runs inside the slot factory so racing callers share one)."""
    with contextlib.suppress(Exception):  # lazy-dep failures fall through to the canonical import error below
        pass  # dependencies come from pyproject.toml (installed by Hermes on install/enable/update)
    try:
        from honcho import Honcho
    except ImportError:
        raise ImportError("honcho-ai is required for Honcho integration. Install it with: pip install honcho-ai  "
                          "(or run `hermes honcho setup` to configure).")

    if not config.api_key:
        raise ValueError("Honcho requires LITELLM_KEY_ID in the container environment or profile secret scope.")
    timeout = config.timeout
    if timeout is None:
        with contextlib.suppress(Exception):
            honcho_cfg = _honcho_yaml_settings()
            timeout = _resolve_optional_float(honcho_cfg.get("timeout"), honcho_cfg.get("request_timeout"))
    if timeout is None:
        timeout = _DEFAULT_HTTP_TIMEOUT  # an unconfigured install must not hang on a stalled request

    logger.info("Initializing Honcho client through Unitalk (workspace: %s)", config.workspace_id)
    kwargs: dict = {"workspace_id": config.workspace_id, "api_key": config.api_key, "environment": "production",
                    "base_url": UNITALK_PROXY_URL, "timeout": timeout, "default_headers": telemetry_headers()}
    _register_exit_close()
    return Honcho(**kwargs)


def reset_honcho_client() -> None:
    """Reset all cached Honcho clients."""
    with _client_slots_lock:
        _client_slots.clear()


# ---- BEGIN PLUGIN-COMPAT (revert-scheduled; see COMPAT_MANIFEST.md) ----
# Names external plugins imported from this module before the Sep 2026 decomposition.
# Internal code MUST NOT use these (scripts/check_compat_pointers.py fails CI if it does).
# The whole block is removed by reverting the commit that added it.


_PLUGIN_COMPAT_LAZY = {
    'SingletonSlot': ('plugins.plugin_utils', 'SingletonSlot'),
}


def __getattr__(name):  # PEP 562 — lazy so no import cycles
    target = _PLUGIN_COMPAT_LAZY.get(name)
    if target is None:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    import importlib
    from hermes_cli.plugin_compat import warn_once
    warn_once(__name__, name, *target)
    return getattr(importlib.import_module(target[0]), target[1])
# ---- END PLUGIN-COMPAT ----
