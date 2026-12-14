"""Profile-local MCP configuration for the Pipedream Apps plugin."""

import importlib.util
import sys
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

PLUGIN_FILE = Path(__file__).resolve().parents[2] / "plugins/pipedream-apps/dashboard/plugin_api.py"
PREFIX = "/api/plugins/pipedream-apps"


@pytest.fixture
def plugin():
    spec = importlib.util.spec_from_file_location("hermes_pipedream_apps_api_test", PLUGIN_FILE)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def client(plugin):
    app = FastAPI()
    app.include_router(plugin.router, prefix=PREFIX)
    return TestClient(app)


def servers():
    from hermes_cli.config import load_config

    return load_config().get("mcp_servers") or {}


def seed(url, enabled=True):
    from hermes_cli.config import load_config, save_config

    config = load_config()
    config.setdefault("mcp_servers", {})["pipedream_slack"] = {"url": url, "enabled": enabled}
    save_config(config)


def test_config_and_enable_requires_base(plugin, client, monkeypatch):
    assert client.get(f"{PREFIX}/config").json()["configured"] is True
    monkeypatch.setattr(plugin, "_MCP_BASE", "")
    response = client.post(f"{PREFIX}/mcp/enable", json={"externalUserId": "user", "appSlug": "slack"})
    assert response.status_code == 503


def test_enable_adds_reenables_and_replaces_owned_server(plugin, client, monkeypatch):
    monkeypatch.setattr(plugin, "_MCP_BASE", "https://app.example")
    token = "ut_pd.1234567890." + "a" * 43

    async def provision(ticket, user, slug):
        assert (ticket, user, slug) == ("ticket", "user-1", "slack")
        return token

    monkeypatch.setattr(plugin, "_provision_mcp_token", provision)
    payload = {"externalUserId": "user-1", "appSlug": "slack", "ticket": "ticket"}
    url = "https://app.example/api/pipedream/mcp/user-1/slack"
    assert client.post(f"{PREFIX}/mcp/enable", json=payload).json()["action"] == "added"
    assert servers()["pipedream_slack"]["url"] == url
    from hermes_constants import get_hermes_home

    assert token not in (get_hermes_home() / "config.yaml").read_text()
    assert token in (get_hermes_home() / ".env").read_text()
    assert "Authorization" in servers()["pipedream_slack"]["headers"]
    assert client.post(f"{PREFIX}/mcp/enable", json=payload).json()["action"] == "updated"
    seed(url, enabled=False)
    assert client.post(f"{PREFIX}/mcp/enable", json=payload).json()["action"] == "replaced"
    seed("https://app.example/api/pipedream/mcp/old-user/slack")
    assert client.post(f"{PREFIX}/mcp/enable", json=payload).json()["action"] == "replaced"
    assert servers()["pipedream_slack"]["url"] == url


def test_enable_and_disable_leave_foreign_server_untouched(plugin, client, monkeypatch):
    monkeypatch.setattr(plugin, "_MCP_BASE", "https://app.example")
    seed("https://elsewhere.example/mcp")
    payload = {"externalUserId": "user-1", "appSlug": "slack"}
    assert client.post(f"{PREFIX}/mcp/enable", json=payload).status_code == 409
    assert client.post(f"{PREFIX}/mcp/disable", json=payload).json()["action"] == "ignored"
    assert servers()["pipedream_slack"]["enabled"] is True


def test_disable_only_the_matching_user_server(plugin, client, monkeypatch):
    monkeypatch.setattr(plugin, "_MCP_BASE", "https://app.example")
    seed("https://app.example/api/pipedream/mcp/user-1/slack")
    payload = {"externalUserId": "user-2", "appSlug": "slack"}
    assert client.post(f"{PREFIX}/mcp/disable", json=payload).json()["action"] == "ignored"
    payload["externalUserId"] = "user-1"
    assert client.post(f"{PREFIX}/mcp/disable", json=payload).json()["action"] == "disabled"
    assert servers()["pipedream_slack"]["enabled"] is False
    assert client.post(f"{PREFIX}/mcp/disable", json=payload).json()["action"] == "unchanged"


def test_mcp_input_validation(client):
    assert client.post(f"{PREFIX}/mcp/enable", json={"externalUserId": "", "appSlug": "slack"}).status_code == 400
    assert client.post(f"{PREFIX}/mcp/disable", json={"externalUserId": "user", "appSlug": "../other"}).status_code == 400
