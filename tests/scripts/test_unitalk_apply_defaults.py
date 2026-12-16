"""Boot-time Unitalk defaults reach homes created before the default existed.

The template only seeds a volume's first boot; ``scripts/unitalk_apply_defaults.py`` runs on every
boot and fills the image/video defaults in wherever the home has not chosen a provider itself, and
turns video generation and the knowledge-base plugin on once per home.
"""
from __future__ import annotations

import importlib.util
import os
import subprocess
import sys
from pathlib import Path

import hermes_yaml as yaml
import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPT = REPO_ROOT / "scripts" / "unitalk_apply_defaults.py"


def _load_script_module():
    spec = importlib.util.spec_from_file_location("unitalk_apply_defaults_test_module", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _run(hermes_home: Path) -> subprocess.CompletedProcess[str]:
    env = os.environ.copy()
    env.update({"HERMES_HOME": str(hermes_home), "HERMES_SKIP_CHMOD": "1", "PYTHONPATH": str(REPO_ROOT)})
    return subprocess.run(
        [sys.executable, str(SCRIPT)], cwd=str(REPO_ROOT), env=env,
        capture_output=True, text=True, check=False,
    )


def _section(path: Path, key: str):
    return (yaml.safe_load(path.read_text(encoding="utf-8")) or {}).get(key)


def _image_gen(path: Path) -> dict:
    return _section(path, "image_gen")


def test_model_switch_confirmation_default_reaches_existing_profiles(tmp_path: Path) -> None:
    root_config = tmp_path / "config.yaml"
    legacy_config = tmp_path / "profiles" / "assistant" / "config.yaml"
    custom_config = tmp_path / "profiles" / "custom" / "config.yaml"
    for path in (legacy_config, custom_config):
        path.parent.mkdir(parents=True)
    root_config.write_text("model:\n  default: gpt-6-luna\n  provider: unitalk\n", encoding="utf-8")
    legacy_config.write_text("model: gpt-6-astra\n", encoding="utf-8")
    custom_config.write_text("model:\n  switch_context_confirm_tokens: 150000\n", encoding="utf-8")

    result = _run(tmp_path)
    assert result.returncode == 0, result.stderr
    assert _section(root_config, "model") == {
        "default": "gpt-6-luna", "provider": "unitalk", "switch_context_confirm_tokens": 0,
    }
    assert _section(legacy_config, "model") == {
        "default": "gpt-6-astra", "switch_context_confirm_tokens": 0,
    }
    assert _section(custom_config, "model")["switch_context_confirm_tokens"] == 150_000


def test_connector_default_fills_missing_setting_and_preserves_opt_in(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    profile = tmp_path / "profiles" / "custom" / "config.yaml"
    profile.parent.mkdir(parents=True)
    config.write_text("tools:\n  tool_search: {enabled: off}\n", encoding="utf-8")
    profile.write_text("tools:\n  connectors: {enabled: true}\n", encoding="utf-8")

    result = _run(tmp_path)
    assert result.returncode == 0, result.stderr
    assert _section(config, "tools") == {"tool_search": {"enabled": False}, "connectors": {"enabled": False}}
    assert _section(profile, "tools")["connectors"]["enabled"] is True


def test_gpt_live_gateway_migrates_existing_homes_once(tmp_path: Path) -> None:
    old_url = "https://llmgateway.unitalk.ai/openai_passthrough/v1"
    new_url = "https://llmgateway.unitalk.ai/v1"
    root_config = tmp_path / "config.yaml"
    profile_config = tmp_path / "profiles" / "assistant" / "config.yaml"
    profile_config.parent.mkdir(parents=True)
    for config in (root_config, profile_config):
        config.write_text(
            f"# keep this comment\nvoice:\n  voice_chat_mode: gpt-live\n"
            f"  gpt_live:\n    base_url: {old_url}\n    voice: marin\n",
            encoding="utf-8",
        )

    assert _run(tmp_path).returncode == 0
    for config in (root_config, profile_config):
        assert _section(config, "voice")["gpt_live"] == {"base_url": new_url, "voice": "marin"}
        assert "# keep this comment" in config.read_text(encoding="utf-8")

    changed = yaml.safe_load(root_config.read_text(encoding="utf-8"))
    changed["voice"]["gpt_live"]["base_url"] = old_url
    root_config.write_text(yaml.safe_dump(changed), encoding="utf-8")
    assert _run(tmp_path).returncode == 0
    assert _section(root_config, "voice")["gpt_live"]["base_url"] == old_url


def test_gpt_live_gateway_preserves_custom_url(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    custom_url = "https://voice.example.com/v1"
    config.write_text(yaml.safe_dump({"voice": {"gpt_live": {"base_url": custom_url}}}), encoding="utf-8")

    assert _run(tmp_path).returncode == 0
    assert _section(config, "voice")["gpt_live"]["base_url"] == custom_url


@pytest.mark.parametrize("home_type", ["fresh-home", "old-tts", "no-tts", "legacy-edge"])
def test_read_aloud_uses_unitalk_gateway(tmp_path: Path, monkeypatch, home_type: str) -> None:
    from types import SimpleNamespace

    from hermes_cli.config import seed_config_file
    from tools import tts_tool

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    config = tmp_path / "config.yaml"
    if home_type == "old-tts":
        config.write_text(
            "model:\n  provider: unitalk\n  base_url: https://llmgateway.unitalk.ai/v1\n"
            "tts:\n  provider: openai\n  speed: '1.0'\n"
            "  edge:\n    voice: fr-FR-VivienneMultilingualNeural\n",
            encoding="utf-8",
        )
    elif home_type == "no-tts":
        config.write_text("model:\n  provider: unitalk\n", encoding="utf-8")
        (tmp_path / ".unitalk-tts-gateway").write_text("already checked\n", encoding="utf-8")
    elif home_type == "legacy-edge":
        config.write_text(
            "tts:\n  edge:\n    voice: fr-FR-VivienneMultilingualNeural\n"
            "  speed: '1.0'\n  provider: edge\n  openai:\n"
            "    model: tts\n    voice: nova\n    base_url: https://llmgateway.unitalk.ai/v1\n",
            encoding="utf-8",
        )
        for marker in (".unitalk-tts-gateway", ".unitalk-tts-default", ".unitalk-tts-model"):
            (tmp_path / marker).write_text("already applied\n", encoding="utf-8")
    else:
        assert seed_config_file(config)
    assert _run(tmp_path).returncode == 0
    assert _section(config, "tts")["provider"] == "openai"

    endpoints = []
    requested_models = []

    class Client:
        def __init__(self, *, api_key, base_url):
            assert api_key == "test-key"
            endpoints.append(base_url)
            self.audio = SimpleNamespace(speech=SimpleNamespace(create=self.create))

        def create(self, **kwargs):
            requested_models.append(kwargs["model"])
            return SimpleNamespace(stream_to_file=lambda path: Path(path).write_bytes(b"ID3audio"))

        def close(self):
            pass

    monkeypatch.setattr(tts_tool, "_import_openai_client", lambda: Client)
    result = yaml.safe_load(tts_tool.text_to_speech_tool("Hello", output_path=str(tmp_path / "read.mp3")))
    assert result["success"], result
    assert endpoints == ["https://llmgateway.unitalk.ai/v1"]
    assert requested_models == ["gpt-4o-mini-tts"]
    assert _section(config, "tts")["openai"]["model"] == "gpt-4o-mini-tts"
    if home_type == "legacy-edge":
        assert _section(config, "tts")["openai"]["voice"] == "nova"


def test_previous_gateway_defaults_receive_explicit_tts_model_once(tmp_path: Path) -> None:
    root_config = tmp_path / "config.yaml"
    profile_config = tmp_path / "profiles" / "assistant" / "config.yaml"
    profile_config.parent.mkdir(parents=True)
    for config in (root_config, profile_config):
        config.write_text(
            "# preserve this comment\nmodel:\n  provider: unitalk\n"
            "tts:\n  provider: openai\n  openai:\n"
            "    base_url: https://llmgateway.unitalk.ai/v1\n    voice: coral\n",
            encoding="utf-8",
        )
        for marker in (".unitalk-tts-gateway", ".unitalk-tts-default"):
            (config.parent / marker).write_text("already applied\n", encoding="utf-8")

    assert _run(tmp_path).returncode == 0
    for config in (root_config, profile_config):
        assert _section(config, "tts")["openai"] == {
            "base_url": "https://llmgateway.unitalk.ai/v1",
            "model": "gpt-4o-mini-tts",
            "voice": "coral",
        }
        assert "# preserve this comment" in config.read_text(encoding="utf-8")

    updated = yaml.safe_load(root_config.read_text(encoding="utf-8"))
    updated["tts"]["openai"].pop("model")
    root_config.write_text(yaml.safe_dump(updated), encoding="utf-8")
    assert _run(tmp_path).returncode == 0
    assert "model" not in _section(root_config, "tts")["openai"]


@pytest.mark.parametrize("provider", ["edge", "openai"])
def test_legacy_unitalk_tts_migrates_each_home_once(tmp_path: Path, provider: str) -> None:
    root_config = tmp_path / "config.yaml"
    profile_config = tmp_path / "profiles" / "assistant" / "config.yaml"
    profile_config.parent.mkdir(parents=True)
    original = {
        "provider": provider,
        "speed": "1.0",
        "edge": {"voice": "fr-FR-VivienneMultilingualNeural"},
        "openai": {"model": "tts", "voice": "nova", "base_url": "https://llmgateway.unitalk.ai/v1"},
    }
    for config in (root_config, profile_config):
        config.write_text("# keep this comment\n" + yaml.safe_dump({"tts": original}), encoding="utf-8")
        for marker in (".unitalk-tts-gateway", ".unitalk-tts-default", ".unitalk-tts-model"):
            (config.parent / marker).write_text("already applied\n", encoding="utf-8")

    assert _run(tmp_path).returncode == 0
    for config in (root_config, profile_config):
        tts = _section(config, "tts")
        assert tts == {**original, "provider": "openai", "openai": {**original["openai"], "model": "gpt-4o-mini-tts"}}
        assert "# keep this comment" in config.read_text(encoding="utf-8")

    root_config.write_text(yaml.safe_dump({"tts": original}), encoding="utf-8")
    assert _run(tmp_path).returncode == 0
    assert _section(root_config, "tts") == original


@pytest.mark.parametrize("tts", [
    {"provider": "edge", "openai": {"base_url": "https://llmgateway.unitalk.ai/v1"}},
    {"provider": "edge", "edge": {"voice": "custom-edge"},
     "openai": {"base_url": "https://llmgateway.unitalk.ai/v1", "model": "tts"}},
    {"provider": "edge", "edge": {"voice": "fr-FR-VivienneMultilingualNeural"},
     "openai": {"base_url": "https://llmgateway.unitalk.ai/v1", "model": "custom-tts"}},
    {"provider": "edge", "edge": {"voice": "fr-FR-VivienneMultilingualNeural"},
     "openai": {"base_url": "https://custom.example/v1", "model": "tts"}},
    {"provider": "openai", "openai": {"base_url": "https://other.example/v1"}},
    {"provider": "openai", "openai": {"base_url": "https://llmgateway.unitalk.ai/v1", "model": "custom-tts"}},
])
def test_tts_model_migration_preserves_explicit_choices(tmp_path: Path, tts: dict) -> None:
    config = tmp_path / "config.yaml"
    config.write_text(yaml.safe_dump({"model": {"provider": "unitalk"}, "tts": tts}), encoding="utf-8")
    for marker in (".unitalk-tts-gateway", ".unitalk-tts-default"):
        (tmp_path / marker).write_text("already applied\n", encoding="utf-8")

    assert _run(tmp_path).returncode == 0
    assert _section(config, "tts") == tts


@pytest.mark.parametrize("override", [
    {"provider": "edge", "edge": {"voice": "fr-FR-VivienneMultilingualNeural"}},
    {"provider": "openai", "edge": {"voice": "fr-FR-VivienneMultilingualNeural"},
     "openai": {"base_url": "https://api.openai.com/v1"}},
    {"provider": "openai", "edge": {"voice": "fr-FR-VivienneMultilingualNeural"},
     "openai": {"api_key": "custom-key"}},
])
def test_tts_gateway_migration_preserves_explicit_choices(tmp_path: Path, override: dict) -> None:
    config = tmp_path / "config.yaml"
    config.write_text(yaml.safe_dump({"model": {"provider": "unitalk"}, "tts": override}), encoding="utf-8")

    assert _run(tmp_path).returncode == 0
    assert _section(config, "tts") == override


def test_tts_gateway_migration_does_not_override_later_changes(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    original_tts = {"provider": "openai", "edge": {"voice": "fr-FR-VivienneMultilingualNeural"}}
    config.write_text(yaml.safe_dump({"model": {"provider": "unitalk"}, "tts": original_tts}), encoding="utf-8")
    assert _run(tmp_path).returncode == 0
    assert _section(config, "tts")["openai"]["base_url"] == "https://llmgateway.unitalk.ai/v1"

    changed = yaml.safe_load(config.read_text(encoding="utf-8"))
    changed["tts"] = original_tts
    config.write_text(yaml.safe_dump(changed), encoding="utf-8")
    assert _run(tmp_path).returncode == 0
    assert _section(config, "tts") == original_tts


def test_tts_gateway_migration_preserves_dedicated_voice_key(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    tts = {"provider": "openai", "edge": {"voice": "fr-FR-VivienneMultilingualNeural"}}
    config.write_text(yaml.safe_dump({"model": {"provider": "unitalk"}, "tts": tts}), encoding="utf-8")
    (tmp_path / ".env").write_text("VOICE_TOOLS_OPENAI_KEY=custom-voice-key\n", encoding="utf-8")

    assert _run(tmp_path).returncode == 0
    assert _section(config, "tts") == tts


@pytest.mark.parametrize("existing_tts", [None, {}, {"speed": "1.25"}])
def test_existing_home_without_tts_provider_gets_unitalk_default(tmp_path: Path, existing_tts) -> None:
    config = tmp_path / "config.yaml"
    initial = {"model": {"provider": "unitalk"}}
    if existing_tts is not None:
        initial["tts"] = existing_tts
    config.write_text(yaml.safe_dump(initial), encoding="utf-8")
    (tmp_path / ".unitalk-tts-gateway").write_text("already checked\n", encoding="utf-8")

    assert _run(tmp_path).returncode == 0
    tts = _section(config, "tts")
    assert tts["provider"] == "openai"
    assert tts["openai"]["base_url"] == "https://llmgateway.unitalk.ai/v1"
    assert tts["edge"]["voice"] == "fr-FR-VivienneMultilingualNeural"
    assert tts["speed"] == (existing_tts or {}).get("speed", "1.0")

    updated = yaml.safe_load(config.read_text(encoding="utf-8"))
    updated["tts"] = {"provider": "edge"}
    config.write_text(yaml.safe_dump(updated), encoding="utf-8")
    assert _run(tmp_path).returncode == 0
    assert _section(config, "tts") == {"provider": "edge"}


@pytest.mark.parametrize("tts", [
    {"provider": "edge"},
    {"provider": "openai"},
    {"openai": {"api_key": "direct-key"}},
    {"use_gateway": True},
])
def test_tts_default_migration_preserves_existing_choices(tmp_path: Path, tts: dict) -> None:
    config = tmp_path / "config.yaml"
    config.write_text(yaml.safe_dump({"tts": tts}), encoding="utf-8")
    (tmp_path / ".unitalk-tts-gateway").write_text("already checked\n", encoding="utf-8")

    assert _run(tmp_path).returncode == 0
    assert _section(config, "tts") == tts


def test_tts_default_migration_preserves_dedicated_voice_key(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    config.write_text("agent: {}\n", encoding="utf-8")
    (tmp_path / ".env").write_text("VOICE_TOOLS_OPENAI_KEY=custom-voice-key\n", encoding="utf-8")
    (tmp_path / ".unitalk-tts-gateway").write_text("already checked\n", encoding="utf-8")

    assert _run(tmp_path).returncode == 0
    assert _section(config, "tts") is None


def test_existing_home_without_image_settings_gets_the_unitalk_default(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    config.write_text("# operator note\nagent:\n  max_turns: 42\n", encoding="utf-8")

    proc = _run(tmp_path)

    assert proc.returncode == 0, proc.stderr
    assert _image_gen(config) == _load_script_module().IMAGE_GEN_DEFAULT
    text = config.read_text(encoding="utf-8")
    assert "# operator note" in text
    assert yaml.safe_load(text)["agent"]["max_turns"] == 42


def test_home_that_chose_an_image_provider_is_left_alone(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    chosen = {"provider": "fal", "model": "fal-ai/flux-2-pro"}
    config.write_text(yaml.safe_dump({"image_gen": chosen}), encoding="utf-8")

    proc = _run(tmp_path)

    assert proc.returncode == 0, proc.stderr
    assert _image_gen(config) == chosen


def test_named_profiles_receive_the_default_too(tmp_path: Path) -> None:
    (tmp_path / "config.yaml").write_text("agent:\n  max_turns: 90\n", encoding="utf-8")
    profile_config = tmp_path / "profiles" / "designer" / "config.yaml"
    profile_config.parent.mkdir(parents=True)
    profile_config.write_text("agent:\n  max_turns: 90\n", encoding="utf-8")

    proc = _run(tmp_path)

    assert proc.returncode == 0, proc.stderr
    assert _image_gen(profile_config)["provider"] == "unitalk"
    assert _section(profile_config, "video_gen")["provider"] == "unitalk"
    assert _section(profile_config, "tts")["openai"]["base_url"] == "https://llmgateway.unitalk.ai/v1"


def test_second_boot_changes_nothing(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    config.write_text("agent:\n  max_turns: 90\n", encoding="utf-8")
    assert _run(tmp_path).returncode == 0
    after_first = config.read_bytes()

    proc = _run(tmp_path)

    assert proc.returncode == 0, proc.stderr
    assert config.read_bytes() == after_first
    assert "applied Unitalk defaults" not in proc.stdout


def test_boot_default_matches_the_template_new_homes_are_seeded_from() -> None:
    template = yaml.safe_load((REPO_ROOT / "cli-config.yaml.example").read_text(encoding="utf-8"))

    assert template["image_gen"] == _load_script_module().IMAGE_GEN_DEFAULT
    assert template["tts"] == _load_script_module().TTS_DEFAULT


def _video_on(path: Path) -> bool:
    from hermes_cli.tools_config import _get_platform_tools

    return "video_gen" in _get_platform_tools(yaml.safe_load(path.read_text(encoding="utf-8")), "cli")


def test_existing_home_gets_the_video_default_and_video_turned_on(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    config.write_text("agent:\n  max_turns: 42\n", encoding="utf-8")
    assert not _video_on(config)

    proc = _run(tmp_path)

    assert proc.returncode == 0, proc.stderr
    assert _section(config, "video_gen") == _load_script_module().VIDEO_GEN_DEFAULT
    assert _video_on(config)
    from hermes_cli.tools_config import _get_platform_tools
    assert "terminal" in _get_platform_tools(yaml.safe_load(config.read_text(encoding="utf-8")), "cli")


def test_video_switched_off_after_the_first_boot_stays_off(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    config.write_text("agent:\n  max_turns: 42\n", encoding="utf-8")
    assert _run(tmp_path).returncode == 0
    switched_off = yaml.safe_load(config.read_text(encoding="utf-8"))
    switched_off["platform_toolsets"]["cli"] = ["hermes-cli"]
    config.write_text(yaml.safe_dump(switched_off), encoding="utf-8")

    proc = _run(tmp_path)

    assert proc.returncode == 0, proc.stderr
    assert not _video_on(config)


def test_a_saved_toolset_list_keeps_its_choices_and_gains_video(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    config.write_text(yaml.safe_dump({"platform_toolsets": {"cli": ["file", "terminal", "my-mcp"]}}), encoding="utf-8")

    proc = _run(tmp_path)

    assert proc.returncode == 0, proc.stderr
    assert _section(config, "platform_toolsets")["cli"] == ["file", "terminal", "my-mcp", "video_gen"]


def test_an_explicitly_empty_toolset_list_is_left_empty(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    config.write_text(yaml.safe_dump({"platform_toolsets": {"cli": []}}), encoding="utf-8")

    proc = _run(tmp_path)

    assert proc.returncode == 0, proc.stderr
    assert _section(config, "platform_toolsets")["cli"] == []


def test_home_that_chose_a_video_provider_keeps_it(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    chosen = {"provider": "fal", "model": "veo3.1"}
    config.write_text(yaml.safe_dump({"video_gen": chosen}), encoding="utf-8")

    proc = _run(tmp_path)

    assert proc.returncode == 0, proc.stderr
    assert _section(config, "video_gen") == chosen


def test_template_turns_video_on_with_the_boot_video_default() -> None:
    template = yaml.safe_load((REPO_ROOT / "cli-config.yaml.example").read_text(encoding="utf-8"))

    assert template["video_gen"] == _load_script_module().VIDEO_GEN_DEFAULT
    from hermes_cli.tools_config import _get_platform_tools
    assert "video_gen" in _get_platform_tools(template, "cli")


def _plugins(path: Path) -> dict:
    return _section(path, "plugins")


def test_existing_home_gets_the_knowledge_base_plugin_enabled(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    config.write_text(yaml.safe_dump({"plugins": {"enabled": ["email-platform"], "disabled": ["honcho"]}}),
                      encoding="utf-8")

    proc = _run(tmp_path)

    assert proc.returncode == 0, proc.stderr
    assert _plugins(config) == {"enabled": ["email-platform", "knowledge-base"], "disabled": ["honcho"]}


def test_a_disabled_knowledge_base_plugin_stays_disabled(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    config.write_text(yaml.safe_dump({"plugins": {"enabled": [], "disabled": ["knowledge-base"]}}), encoding="utf-8")

    proc = _run(tmp_path)

    assert proc.returncode == 0, proc.stderr
    assert _plugins(config)["enabled"] == []


def test_knowledge_base_switched_off_after_the_first_boot_stays_off(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    config.write_text(yaml.safe_dump({"plugins": {"enabled": []}}), encoding="utf-8")
    assert _run(tmp_path).returncode == 0
    switched_off = yaml.safe_load(config.read_text(encoding="utf-8"))
    assert switched_off["plugins"]["enabled"] == ["knowledge-base"]
    switched_off["plugins"]["enabled"] = []
    config.write_text(yaml.safe_dump(switched_off), encoding="utf-8")

    proc = _run(tmp_path)

    assert proc.returncode == 0, proc.stderr
    assert _plugins(config)["enabled"] == []


def test_stamped_home_without_a_plugins_section_gets_knowledge_base(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    config.write_text("_config_version: 53\nagent:\n  max_turns: 42\n", encoding="utf-8")

    proc = _run(tmp_path)

    assert proc.returncode == 0, proc.stderr
    assert _plugins(config) == {"enabled": ["knowledge-base"]}


def test_home_awaiting_the_plugin_opt_in_migration_gets_knowledge_base_after_it(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    config.write_text("_config_version: 20\nagent:\n  max_turns: 42\n", encoding="utf-8")
    assert _run(tmp_path).returncode == 0
    assert _plugins(config) is None
    migrated = yaml.safe_load(config.read_text(encoding="utf-8"))
    migrated["plugins"] = {"enabled": ["my-plugin"]}
    config.write_text(yaml.safe_dump(migrated), encoding="utf-8")

    proc = _run(tmp_path)

    assert proc.returncode == 0, proc.stderr
    assert _plugins(config)["enabled"] == ["my-plugin", "knowledge-base"]
