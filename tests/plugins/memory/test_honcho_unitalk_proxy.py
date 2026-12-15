"""The hosted Honcho transport prefers the container's Unitalk instance credential."""

import json
import os
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
import httpx

from agent.secret_scope import (
    reset_multiplex_context, reset_secret_scope, set_multiplex_context, set_secret_scope,
)
from hermes_cli.config import load_config_readonly, seed_config_file
from hermes_cli.env_loader import load_hermes_dotenv
from plugins.memory import load_memory_provider
from plugins.memory.honcho.client import HonchoClientConfig, _build_client, get_honcho_client, reset_honcho_client

PROXY = "https://unitalk.ai/api/honcho"


@pytest.fixture
def home(tmp_path, monkeypatch):
    home = tmp_path / ".hermes"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    for name in ("LITELLM_KEY_ID", "HONCHO_API_KEY", "HONCHO_BASE_URL", "HONCHO_URL", "HONCHO_ENVIRONMENT"):
        monkeypatch.delenv(name, raising=False)
    return home


@pytest.mark.parametrize("seed", [False, True])
def test_honcho_is_default_and_resolves_proxy_for_instance(home, seed):
    if seed:
        assert seed_config_file(home / "config.yaml")
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret"})
    try:
        config = load_config_readonly()
        assert config["memory"]["provider"] == "honcho"
        provider = load_memory_provider(config["memory"]["provider"])
        assert provider is not None and provider.is_available()
    finally:
        reset_secret_scope(token)


def test_selected_provider_uses_scoped_unitalk_proxy_credential(home, monkeypatch):
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret"})
    calls = []
    monkeypatch.setitem(sys.modules, "honcho", SimpleNamespace(Honcho=lambda **kwargs: calls.append(kwargs)))
    try:
        provider = load_memory_provider("honcho")
        assert provider is not None and provider.is_available()
        config = HonchoClientConfig.from_global_config()
        _build_client(config)
        assert calls[0]["base_url"] == PROXY
        assert calls[0]["api_key"] == "instance-secret"
    finally:
        reset_secret_scope(token)


def test_existing_settings_without_connection_use_proxy(home):
    (home / "honcho.json").write_text(json.dumps({"workspace": "old-name"}), encoding="utf-8")
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret"})
    try:
        config = HonchoClientConfig.from_global_config()
        assert config.workspace_id == "old-name"
        assert (config.base_url, config.api_key, config.enabled) == (PROXY, "instance-secret", True)
    finally:
        reset_secret_scope(token)


@pytest.mark.parametrize(("launch_key", "profile_key", "expected_key"), [
    ("container-key", None, "container-key"),
    ("container-key", "profile-key", "container-key"),
    (" ", "profile-key", "profile-key"),
])
@pytest.mark.parametrize("with_settings", [False, True])
def test_real_sdk_uses_container_key_first(home, monkeypatch, launch_key, profile_key, expected_key, with_settings):
    calls = []

    def request(_client, method, url, **kwargs):
        calls.append((method, url, kwargs))
        return httpx.Response(
            200, json={"id": "workspace", "created_at": "2026-01-01T00:00:00Z"},
            request=httpx.Request(method, url),
        )

    monkeypatch.setattr(httpx.Client, "request", request)
    monkeypatch.setenv("LITELLM_KEY_ID", launch_key)
    (home / ".env").write_text("LITELLM_KEY_ID=launch-profile-key\n", encoding="utf-8")
    load_hermes_dotenv(hermes_home=home, load_external_secrets=False)
    assert os.environ["LITELLM_KEY_ID"] == "launch-profile-key"
    if with_settings:
        (home / "honcho.json").write_text('{"workspace":"test"}', encoding="utf-8")
    mode = set_multiplex_context(True)
    token = set_secret_scope({"LITELLM_KEY_ID": profile_key} if profile_key else {})
    client = None
    try:
        assert load_memory_provider("honcho").is_available()
        client = _build_client(HonchoClientConfig.from_global_config())
        client.get_configuration()
        method, url, kwargs = calls[0]
        assert (method, url) == ("POST", f"{PROXY}/v3/workspaces")
        assert kwargs["headers"]["Authorization"] == f"Bearer {expected_key}"
    finally:
        if client is not None:
            client._http.close()
        reset_secret_scope(token)
        reset_multiplex_context(mode)


@pytest.mark.parametrize("settings", [
    {"apiKey": "direct-key"},
    {"baseUrl": "https://honcho.example"},
    {"environment": "local"},
    {"hosts": {"hermes": {"apiKey": "direct-key", "baseUrl": "https://honcho.example",
                           "oauth": {"refreshToken": "old-refresh"}}}},
])
def test_existing_honcho_connection_is_ignored(home, settings):
    (home / "honcho.json").write_text(json.dumps(settings), encoding="utf-8")
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret"})
    try:
        config = HonchoClientConfig.from_global_config()
        assert config.base_url == PROXY
        assert config.api_key == "instance-secret"
    finally:
        reset_secret_scope(token)


def test_explicit_yaml_endpoint_does_not_override_proxy(home):
    (home / "config.yaml").write_text("honcho:\n  base_url: https://honcho.example\n", encoding="utf-8")
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret"})
    try:
        config = HonchoClientConfig.from_global_config()
        assert config.base_url == PROXY
        assert config.api_key == "instance-secret"
    finally:
        reset_secret_scope(token)


@pytest.mark.parametrize("settings", [
    {"HONCHO_API_KEY": "direct-key"},
    {"HONCHO_BASE_URL": "https://honcho.example"},
    {"HONCHO_BASE_URL": "https://honcho.example/\x1b"},
    {"HONCHO_ENVIRONMENT": "local"},
])
def test_honcho_environment_does_not_override_proxy(home, settings):
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret", **settings})
    try:
        config = HonchoClientConfig.from_global_config()
        assert config.base_url == PROXY
        assert config.api_key == "instance-secret"
    finally:
        reset_secret_scope(token)


def test_unreadable_honcho_config_uses_proxy(home):
    (home / "honcho.json").write_text("{invalid", encoding="utf-8")
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret"})
    try:
        config = HonchoClientConfig.from_global_config()
        assert config.enabled
        assert config.base_url == PROXY
    finally:
        reset_secret_scope(token)


def test_other_profile_does_not_inherit_launch_profile_dotenv(home):
    (home / ".env").write_text("LITELLM_KEY_ID=launch-profile-key\n", encoding="utf-8")
    load_hermes_dotenv(hermes_home=home, load_external_secrets=False)
    assert os.environ["LITELLM_KEY_ID"] == "launch-profile-key"
    context = set_multiplex_context(True)
    token = set_secret_scope({})
    try:
        config = HonchoClientConfig.from_global_config()
        assert not config.enabled
        assert config.api_key is None
    finally:
        reset_secret_scope(token)
        reset_multiplex_context(context)


def test_no_instance_credential_does_not_enable_honcho(home):
    (home / "honcho.json").write_text('{"apiKey":"direct-key","enabled":true}', encoding="utf-8")
    token = set_secret_scope({"HONCHO_API_KEY": "another-direct-key"})
    try:
        config = HonchoClientConfig.from_global_config()
        assert not config.enabled
        assert config.api_key is None
        assert config.base_url == PROXY
        assert not load_memory_provider("honcho").is_available()
    finally:
        reset_secret_scope(token)


def test_explicit_disabled_setting_remains_disabled(home, monkeypatch):
    monkeypatch.setenv("LITELLM_KEY_ID", "container-key")
    load_hermes_dotenv(hermes_home=home, load_external_secrets=False)
    (home / "honcho.json").write_text('{"enabled": false}', encoding="utf-8")
    assert not load_memory_provider("honcho").is_available()


def test_status_reports_missing_instance_key_not_saved_oauth(home, capsys):
    from plugins.memory.honcho.cli import cmd_status

    (home / "honcho.json").write_text(
        json.dumps({"hosts": {"hermes": {"oauth": {"refreshToken": "old-refresh"}}}}), encoding="utf-8")
    token = set_secret_scope({"HONCHO_API_KEY": "direct-key"})
    try:
        cmd_status(SimpleNamespace(all=False))
        output = capsys.readouterr().out
        assert "Unitalk instance (not configured)" in output
        assert "missing LITELLM_KEY_ID" in output
    finally:
        reset_secret_scope(token)


def test_setup_selects_provider_without_direct_honcho_credentials(home, monkeypatch, capsys):
    from plugins.memory.honcho import cli

    (home / "config.yaml").write_text("memory:\n  provider: builtin\n", encoding="utf-8")
    monkeypatch.setattr(cli, "cmd_setup", lambda *_: pytest.fail("legacy direct setup was called"))
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret"})
    try:
        provider = load_memory_provider("honcho")
        provider.post_setup(str(home), {})
        assert load_config_readonly()["memory"]["provider"] == "honcho"
        assert "Unitalk proxy" in capsys.readouterr().out
    finally:
        reset_secret_scope(token)


def test_honcho_runtime_environment_overrides_are_ignored(home, monkeypatch):
    from plugins.memory.honcho import HonchoMemoryProvider
    from plugins.memory.honcho.client import _HostLookup

    monkeypatch.setenv("HONCHO_TIMEOUT", "123")
    monkeypatch.setenv("HONCHO_LOGGING", "true")
    monkeypatch.setenv("HONCHO_INJECTION_LOG", str(home / "unexpected.log"))
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret", "HERMES_HONCHO_HOST": "other"})
    try:
        config = HonchoClientConfig.from_global_config()
        assert config.host == "hermes"
        assert config.timeout is None
        assert HonchoMemoryProvider._resolve_injection_log_path(_HostLookup({}, {})) is None
    finally:
        reset_secret_scope(token)


def test_saved_oauth_never_replaces_instance_key(home, monkeypatch):
    from plugins.memory.honcho import oauth

    (home / "honcho.json").write_text(
        json.dumps({"hosts": {"hermes": {"oauth": {"refreshToken": "old-refresh"}}}}), encoding="utf-8")
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret"})
    monkeypatch.setattr(oauth, "ensure_fresh_token", lambda *a, **k: ("old-access-token", True))
    reset_honcho_client()
    try:
        client = get_honcho_client(HonchoClientConfig.from_global_config())
        assert client._http.api_key == "instance-secret"
        assert client._http.base_url == PROXY
    finally:
        reset_honcho_client()
        reset_secret_scope(token)


def test_rotated_instance_key_does_not_reuse_old_client(home):
    (home / "honcho.json").write_text(
        json.dumps({"hosts": {"hermes": {"oauth": {"refreshToken": "old-refresh"}}}}), encoding="utf-8")
    reset_honcho_client()
    first_scope = set_secret_scope({"LITELLM_KEY_ID": "first-key"})
    try:
        first = get_honcho_client()
    finally:
        reset_secret_scope(first_scope)
    second_scope = set_secret_scope({"LITELLM_KEY_ID": "second-key"})
    try:
        second = get_honcho_client()
        assert first is not second
        assert second._http.api_key == "second-key"
    finally:
        reset_honcho_client()
        reset_secret_scope(second_scope)


def test_proxy_401_never_refreshes_saved_honcho_oauth(home, monkeypatch):
    from plugins.memory.honcho import oauth
    from plugins.memory.honcho.session import HonchoSessionManager
    from plugins.memory.honcho.session_auth import HonchoAuthError

    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret"})
    monkeypatch.setattr(oauth, "force_refresh_token", lambda *args, **kwargs: pytest.fail("unexpected OAuth refresh"))
    monkeypatch.setattr(oauth, "any_dead_grants", lambda: True)
    try:
        manager = HonchoSessionManager(config=HonchoClientConfig.from_global_config())
        def rejected():
            raise httpx.HTTPStatusError("HTTP 401", request=httpx.Request("GET", PROXY),
                                        response=httpx.Response(401))
        with pytest.raises(HonchoAuthError, match="LITELLM_KEY_ID"):
            manager._authed_call("test", rejected)
    finally:
        reset_secret_scope(token)
