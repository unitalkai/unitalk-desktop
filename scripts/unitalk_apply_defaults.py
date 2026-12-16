#!/usr/bin/env python3
"""Apply Unitalk distribution defaults to homes that already exist, on every container boot.

The image seeds config.yaml from cli-config.yaml.example only on a volume's first boot, so a
default added to the template never reaches an instance created earlier. This fills a default
in only where the home has not made its own choice; a section already chosen is never touched.

Video generation is default-off upstream; Unitalk turns it on for the CLI/desktop toolset list.
The knowledge-base plugin is opt-in like every bundled plugin; Unitalk enables it. Both happen
ONCE per home (a marker file records each): a saved list cannot tell "never enabled" from "turned
off", so re-adding them every boot would undo a user's choice to switch one off.

The original Unitalk TTS template omitted its gateway URL. Repair that seeded configuration once,
without replacing an explicitly configured TTS endpoint or credential.
Homes without a TTS selection receive the Unitalk TTS default once.
Existing Unitalk gateway TTS configurations receive the explicit default model once.
The legacy Unitalk gateway's ``tts`` model and seeded Edge selection migrate once.
The GPT Live gateway migration replaces only the old Unitalk URL, once per home.
"""
from __future__ import annotations

import sys
from pathlib import Path

from hermes_cli.config import atomic_config_write, require_readable_config_before_write
from hermes_cli.env_loader import selected_config_backend_name
from hermes_constants import get_hermes_home

# Keep identical to the image_gen / video_gen blocks in cli-config.yaml.example (a test enforces it).
IMAGE_GEN_DEFAULT = {
    "provider": "unitalk",
    "model": "fal_ai/fal-ai/nano-banana-pro",
    "max_parallel_requests": 4,
}
VIDEO_GEN_DEFAULT = {
    "provider": "unitalk",
    "model": "wan-3.0",
}
# Match the first-boot config template.
MODEL_SWITCH_CONFIRM_TOKENS_DEFAULT = 0
VIDEO_TOOLSET = "video_gen"
VIDEO_ENABLED_MARKER = ".unitalk-video-enabled"
KB_PLUGIN = "knowledge-base"
KB_ENABLED_MARKER = ".unitalk-kb-enabled"
TTS_GATEWAY_MARKER = ".unitalk-tts-gateway"
TTS_GATEWAY_URL = "https://llmgateway.unitalk.ai/v1"
TTS_DEFAULT_MARKER = ".unitalk-tts-default"
TTS_MODEL_MARKER = ".unitalk-tts-model"
TTS_LEGACY_ROUTE_MARKER = ".unitalk-tts-legacy-route"
TTS_DEFAULT_MODEL = "gpt-4o-mini-tts"
TTS_DEFAULT = {
    "provider": "openai",
    "speed": "1.0",
    "openai": {"base_url": TTS_GATEWAY_URL, "model": TTS_DEFAULT_MODEL},
    "edge": {"voice": "fr-FR-VivienneMultilingualNeural"},
}
GPT_LIVE_GATEWAY_MARKER = ".unitalk-gpt-live-gateway"
GPT_LIVE_OLD_URL = "https://llmgateway.unitalk.ai/openai_passthrough/v1"
GPT_LIVE_GATEWAY_URL = "https://llmgateway.unitalk.ai/v1"
PLUGIN_OPT_IN_VERSION = 21


def _with_backend_default(config: dict, section: str, default: dict) -> dict:
    """``config`` with ``default`` filled into ``section`` unless the home already chose a backend."""
    current = config.get(section)
    if isinstance(current, dict) and (current.get("provider") or current.get("use_gateway")):
        return config
    merged = dict(current) if isinstance(current, dict) else {}
    for key, value in default.items():
        merged.setdefault(key, value)
    return {**config, section: merged}


def _with_video_toolset(config: dict) -> dict:
    """``config`` with video generation added to the CLI/desktop toolset list.

    An unsaved list means the platform default composite; ``[hermes-cli, video_gen]`` keeps that
    composite and adds video. An explicitly saved EMPTY list is a deliberate zero-tool state.
    """
    from hermes_cli.tools_config import _coerce_platform_toolsets_value, _platform_default_toolset

    platform_toolsets = config.get("platform_toolsets")
    platform_toolsets = dict(platform_toolsets) if isinstance(platform_toolsets, dict) else {}
    saved = _coerce_platform_toolsets_value(platform_toolsets.get("cli"), "cli")
    if saved == []:
        return config
    names = [str(name) for name in saved] if isinstance(saved, list) else [_platform_default_toolset("cli")]
    if VIDEO_TOOLSET in names:
        return config
    platform_toolsets["cli"] = [*names, VIDEO_TOOLSET]
    return {**config, "platform_toolsets": platform_toolsets}


def _awaits_plugin_opt_in_migration(config: dict) -> bool:
    """Whether the opt-in migration is still due to write ``plugins.enabled``.

    It grandfathers a home's installed plugins only while the list is absent, so creating the list
    first would switch them off. It runs only on configs stamped below its version: one stamped at
    or past it, or never stamped, has no migration coming and needs the list created here.
    """
    plugins = config.get("plugins")
    if isinstance(plugins, dict) and isinstance(plugins.get("enabled"), list):
        return False
    version = config.get("_config_version")
    return isinstance(version, int) and version < PLUGIN_OPT_IN_VERSION


def _with_knowledge_base_plugin(config: dict) -> dict:
    """``config`` with the knowledge-base plugin added to ``plugins.enabled`` unless disabled there."""
    plugins = config.get("plugins")
    plugins = plugins if isinstance(plugins, dict) else {}
    enabled = plugins.get("enabled")
    enabled = enabled if isinstance(enabled, list) else []
    disabled = plugins.get("disabled")
    if KB_PLUGIN in enabled or (isinstance(disabled, list) and KB_PLUGIN in disabled):
        return config
    return {**config, "plugins": {**plugins, "enabled": [*enabled, KB_PLUGIN]}}


def _with_tts_gateway(config: dict) -> dict:
    """Repair the original Unitalk-seeded OpenAI TTS route, not other providers or explicit routes."""
    model = config.get("model")
    tts = config.get("tts")
    if not isinstance(model, dict) or model.get("provider") != "unitalk" or not isinstance(tts, dict):
        return config
    edge = tts.get("edge")
    if tts.get("provider") != "openai" or not isinstance(edge, dict) \
            or edge.get("voice") != "fr-FR-VivienneMultilingualNeural":
        return config
    openai = tts.get("openai")
    if openai is not None and not isinstance(openai, dict):
        return config
    openai = openai or {}
    if "base_url" in openai or "api_key" in openai:
        return config
    return {**config, "tts": {**tts, "openai": {**openai, "base_url": TTS_GATEWAY_URL}}}


def _with_tts_default(config: dict) -> dict:
    """Add the Unitalk default only when no provider-specific choice was saved."""
    tts = config.get("tts")
    if tts is not None and not isinstance(tts, dict):
        return config
    tts = tts or {}
    if set(tts) - {"speed", "streaming", "keep_warm_seconds", "max_text_length"}:
        return config
    return {**config, "tts": {**TTS_DEFAULT, **tts}}


def _with_tts_model(config: dict) -> dict:
    """Make the gateway's implicit model explicit without changing saved choices."""
    tts = config.get("tts")
    if not isinstance(tts, dict) or tts.get("provider") != "openai":
        return config
    openai = tts.get("openai")
    if not isinstance(openai, dict) or openai.get("base_url") != TTS_GATEWAY_URL or openai.get("model"):
        return config
    return {**config, "tts": {**tts, "openai": {**openai, "model": TTS_DEFAULT_MODEL}}}


def _with_legacy_tts_route(config: dict) -> dict:
    """Repair the retired Unitalk ``tts`` model and its seeded Edge selection."""
    tts = config.get("tts")
    if not isinstance(tts, dict) or tts.get("use_gateway"):
        return config
    provider = tts.get("provider")
    if provider not in ("edge", "openai"):
        return config
    if provider == "edge" and (not isinstance(tts.get("edge"), dict)
                               or tts["edge"].get("voice") != TTS_DEFAULT["edge"]["voice"]):
        return config
    openai = tts.get("openai")
    if not isinstance(openai, dict) or openai.get("base_url") != TTS_GATEWAY_URL or openai.get("model") != "tts":
        return config
    return {**config, "tts": {**tts, "provider": "openai",
                              "openai": {**openai, "model": TTS_DEFAULT_MODEL}}}


def _with_gpt_live_gateway(config: dict) -> dict:
    """Migrate the retired Unitalk endpoint while preserving custom voice settings."""
    voice = config.get("voice")
    if not isinstance(voice, dict):
        return config
    live = voice.get("gpt_live")
    if not isinstance(live, dict) or live.get("base_url") != GPT_LIVE_OLD_URL:
        return config
    return {**config, "voice": {**voice, "gpt_live": {**live, "base_url": GPT_LIVE_GATEWAY_URL}}}


def _with_model_switch_default(config: dict) -> dict:
    model = config.get("model")
    if isinstance(model, str):
        model = {"default": model}
    elif model is None:
        model = {}
    key = "switch_context_confirm_tokens"
    if not isinstance(model, dict) or key in model:
        return config
    return {**config, "model": {**model, key: MODEL_SWITCH_CONFIRM_TOKENS_DEFAULT}}


def _with_connectors_default(config: dict) -> dict:
    tools = config.get("tools", {})
    if not isinstance(tools, dict):
        return config
    connectors = tools.get("connectors", {})
    if not isinstance(connectors, dict) or "enabled" in connectors:
        return config
    return {**config, "tools": {**tools, "connectors": {**connectors, "enabled": False}}}


def with_unitalk_defaults(config: dict, *, enable_video: bool, enable_kb: bool) -> dict:
    """``config`` with every Unitalk default applied that this home has not chosen against."""
    updated = _with_backend_default(config, "image_gen", IMAGE_GEN_DEFAULT)
    updated = _with_backend_default(updated, "video_gen", VIDEO_GEN_DEFAULT)
    updated = _with_model_switch_default(updated)
    updated = _with_connectors_default(updated)
    updated = _with_video_toolset(updated) if enable_video else updated
    return _with_knowledge_base_plugin(updated) if enable_kb else updated


def _homes() -> list[Path]:
    from hermes_cli.profiles import profiles_to_serve

    homes = [home for _, home in profiles_to_serve(True, include_standalone=True, include_parked=True)]
    return [home for home in dict.fromkeys(homes) if (home / "config.yaml").is_file()]


def _apply(home: Path) -> None:
    path = home / "config.yaml"
    marker = home / VIDEO_ENABLED_MARKER
    kb_marker = home / KB_ENABLED_MARKER
    tts_marker = home / TTS_GATEWAY_MARKER
    tts_default_marker = home / TTS_DEFAULT_MARKER
    tts_model_marker = home / TTS_MODEL_MARKER
    tts_legacy_route_marker = home / TTS_LEGACY_ROUTE_MARKER
    live_marker = home / GPT_LIVE_GATEWAY_MARKER
    config = require_readable_config_before_write(path)
    enable_kb = not kb_marker.exists() and not _awaits_plugin_opt_in_migration(config)
    updated = with_unitalk_defaults(config, enable_video=not marker.exists(), enable_kb=enable_kb)
    if not tts_marker.exists() or not tts_default_marker.exists():
        candidate = updated
        if not tts_marker.exists():
            candidate = _with_tts_gateway(candidate)
        if not tts_default_marker.exists():
            candidate = _with_tts_default(candidate)
        if candidate != updated:
            from agent.runtime_scope import bind_profile_scope
            from agent.secret_scope import get_secret

            with bind_profile_scope(home):
                if not get_secret("VOICE_TOOLS_OPENAI_KEY"):
                    updated = candidate
    if not tts_model_marker.exists():
        updated = _with_tts_model(updated)
    if not tts_legacy_route_marker.exists():
        updated = _with_legacy_tts_route(updated)
    if not live_marker.exists():
        updated = _with_gpt_live_gateway(updated)
    if updated != config:
        atomic_config_write(path, updated)
        changed = ", ".join(key for key in ("image_gen", "video_gen", "model", "tools", "platform_toolsets", "plugins", "tts", "voice")
                            if updated.get(key) != config.get(key))
        print(f"[unitalk-defaults] applied Unitalk defaults ({changed}) to {path}")
    if not marker.exists():
        marker.write_text("video generation enabled once by scripts/unitalk_apply_defaults.py\n", encoding="utf-8")
    if enable_kb:
        kb_marker.write_text("knowledge-base plugin enabled once by scripts/unitalk_apply_defaults.py\n",
                             encoding="utf-8")
    if not tts_marker.exists():
        tts_marker.write_text("Unitalk TTS gateway checked once by scripts/unitalk_apply_defaults.py\n",
                              encoding="utf-8")
    if not tts_default_marker.exists():
        tts_default_marker.write_text("Unitalk TTS default checked once by scripts/unitalk_apply_defaults.py\n",
                                      encoding="utf-8")
    if not tts_model_marker.exists():
        tts_model_marker.write_text("Unitalk TTS model checked once by scripts/unitalk_apply_defaults.py\n",
                                    encoding="utf-8")
    if not tts_legacy_route_marker.exists():
        tts_legacy_route_marker.write_text("Unitalk legacy TTS route checked once by scripts/unitalk_apply_defaults.py\n",
                                           encoding="utf-8")
    if not live_marker.exists():
        live_marker.write_text("Unitalk GPT Live gateway checked once by scripts/unitalk_apply_defaults.py\n",
                               encoding="utf-8")


def main() -> int:
    if selected_config_backend_name(get_hermes_home()) == "remote":
        print("[unitalk-defaults] remote config backend: nothing to apply")
        return 0
    for home in _homes():
        _apply(home)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # a boot must never fail because a default could not be applied
        print(f"[unitalk-defaults] WARNING: {exc}", file=sys.stderr)
        raise SystemExit(0)
