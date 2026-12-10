"""The hosted Honcho transport uses the profile's Unitalk instance credential."""

import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
import httpx

from agent.secret_scope import (
    reset_multiplex_context, reset_secret_scope, set_multiplex_context, set_secret_scope,
)
from hermes_cli.config import load_config_readonly, seed_config_file
from plugins.memory import load_memory_provider
from plugins.memory.honcho.client import HonchoClientConfig, _build_client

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


def test_real_sdk_sends_bearer_to_proxy_without_network(home, monkeypatch):
    calls = []

    def request(_client, method, url, **kwargs):
        calls.append((method, url, kwargs))
        return httpx.Response(
            200, json={"id": "workspace", "created_at": "2026-01-01T00:00:00Z"},
            request=httpx.Request(method, url),
        )

    monkeypatch.setattr(httpx.Client, "request", request)
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret"})
    client = None
    try:
        client = _build_client(HonchoClientConfig.from_global_config())
        client.get_configuration()
        method, url, kwargs = calls[0]
        assert (method, url) == ("POST", f"{PROXY}/v3/workspaces")
        assert kwargs["headers"]["Authorization"] == "Bearer instance-secret"
    finally:
        if client is not None:
            client._http.close()
        reset_secret_scope(token)


@pytest.mark.parametrize("settings", [
    {"apiKey": "direct-key"},
    {"baseUrl": "https://honcho.example"},
    {"environment": "local"},
    {"enabled": False},
])
def test_explicit_honcho_config_is_not_replaced(home, settings):
    (home / "honcho.json").write_text(json.dumps(settings), encoding="utf-8")
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret"})
    try:
        config = HonchoClientConfig.from_global_config()
        assert config.base_url != PROXY
        assert config.api_key != "instance-secret"
    finally:
        reset_secret_scope(token)


def test_explicit_honcho_environment_and_yaml_endpoint_are_preserved(home):
    (home / "config.yaml").write_text("honcho:\n  base_url: https://honcho.example\n", encoding="utf-8")
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret"})
    try:
        config = HonchoClientConfig.from_global_config()
        assert config.base_url != PROXY
        assert config.api_key != "instance-secret"
    finally:
        reset_secret_scope(token)


@pytest.mark.parametrize("settings", [
    {"HONCHO_API_KEY": "direct-key"},
    {"HONCHO_BASE_URL": "https://honcho.example"},
    {"HONCHO_BASE_URL": "https://honcho.example/\x1b"},
    {"HONCHO_ENVIRONMENT": "local"},
])
def test_explicit_environment_does_not_send_instance_key_elsewhere(home, settings):
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret", **settings})
    try:
        config = HonchoClientConfig.from_global_config()
        assert config.base_url != PROXY
        assert config.api_key != "instance-secret"
    finally:
        reset_secret_scope(token)


def test_unreadable_honcho_config_does_not_switch_to_proxy(home):
    (home / "honcho.json").write_text("{invalid", encoding="utf-8")
    token = set_secret_scope({"LITELLM_KEY_ID": "instance-secret"})
    try:
        config = HonchoClientConfig.from_global_config()
        assert not config.enabled
        assert config.base_url is None
    finally:
        reset_secret_scope(token)


def test_other_profile_does_not_inherit_launch_instance_credential(home, monkeypatch):
    monkeypatch.setenv("LITELLM_KEY_ID", "launch-secret")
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
    token = set_secret_scope({})
    try:
        config = HonchoClientConfig.from_global_config()
        assert not config.enabled
        assert config.api_key is None
        assert config.base_url is None
    finally:
        reset_secret_scope(token)
