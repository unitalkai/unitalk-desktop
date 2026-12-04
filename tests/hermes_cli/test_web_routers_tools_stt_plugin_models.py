"""Plugin speech-to-text backends in the Capabilities panel (dashboard/desktop tools router).

A transcription plugin is selectable like the built-in STT providers, and its model catalog is
pickable like image/video generation's. The pick lands in ``stt.<provider>.model``, the key the
transcription dispatcher hands the backend — not a shared ``stt.model`` nothing reads.
Driven through the real routes against a temp ``HERMES_HOME`` with the bundled Unitalk plugin.
"""

from __future__ import annotations

import pytest
import hermes_yaml as yaml

import plugins.transcription.unitalk as unitalk_plugin


@pytest.fixture
def client(monkeypatch, _isolate_hermes_home):
    try:
        from starlette.testclient import TestClient
    except ImportError:
        pytest.skip("fastapi/starlette not installed")

    import hermes_state
    from hermes_constants import get_hermes_home
    from hermes_cli.web_server import app, _SESSION_HEADER_NAME, _SESSION_TOKEN

    monkeypatch.setattr(hermes_state, "DEFAULT_DB_PATH", get_hermes_home() / "state.db")
    test_client = TestClient(app)
    test_client.headers[_SESSION_HEADER_NAME] = _SESSION_TOKEN
    return test_client


def _write_stt(stt: dict) -> None:
    from hermes_constants import get_hermes_home

    (get_hermes_home() / "config.yaml").write_text(yaml.safe_dump({"stt": stt}), encoding="utf-8")


def _stt() -> dict:
    from hermes_constants import get_hermes_home

    return yaml.safe_load((get_hermes_home() / "config.yaml").read_text(encoding="utf-8"))["stt"]


def _plugin_row(client) -> dict:
    resp = client.get("/api/tools/toolsets/stt/config")
    assert resp.status_code == 200, resp.text
    payload = resp.json()
    rows = [row for row in payload["providers"] if row["name"] == "Unitalk"]
    assert len(rows) == 1, payload["providers"]
    return {**rows[0], "_active_provider": payload["active_provider"]}


def test_a_transcription_plugin_is_offered_and_selectable(client) -> None:
    _write_stt({"provider": "local"})
    row = _plugin_row(client)
    assert not row["is_active"]
    assert [ev["key"] for ev in row["env_vars"]] == [unitalk_plugin.KEY_ENV]

    resp = client.put("/api/tools/toolsets/stt/provider", json={"provider": "Unitalk"})

    assert resp.status_code == 200, resp.text
    assert _stt()["provider"] == "unitalk"
    row = _plugin_row(client)
    assert row["is_active"] and row["_active_provider"] == "Unitalk"


def test_the_plugin_catalog_is_picked_into_the_providers_own_section(client) -> None:
    picked = next(mid for mid in unitalk_plugin.MODELS if mid != unitalk_plugin.DEFAULT_MODEL)
    _write_stt({"provider": "unitalk", "unitalk": {"model": unitalk_plugin.DEFAULT_MODEL}})

    catalog = client.get("/api/tools/toolsets/stt/models", params={"provider": "Unitalk"}).json()
    assert catalog["has_models"]
    assert {m["id"] for m in catalog["models"]} == set(unitalk_plugin.MODELS)
    assert catalog["current"] == catalog["default"] == unitalk_plugin.DEFAULT_MODEL

    resp = client.put("/api/tools/toolsets/stt/model", json={"model": picked, "provider": "Unitalk"})

    assert resp.status_code == 200, resp.text
    stt = _stt()
    assert stt["unitalk"]["model"] == picked
    assert "model" not in stt
    after = client.get("/api/tools/toolsets/stt/models", params={"provider": "Unitalk"}).json()
    assert after["current"] == picked


def test_a_model_outside_the_plugin_catalog_is_refused(client) -> None:
    _write_stt({"provider": "unitalk"})

    resp = client.put("/api/tools/toolsets/stt/model", json={"model": "not-a-model", "provider": "Unitalk"})

    assert resp.status_code == 400
    assert "model" not in (_stt().get("unitalk") or {})


def test_a_built_in_stt_provider_still_has_no_catalog_picker(client) -> None:
    _write_stt({"provider": "groq"})

    catalog = client.get("/api/tools/toolsets/stt/models", params={"provider": "Groq"}).json()

    assert catalog["has_models"] is False


def test_hermes_tools_prompts_for_the_plugin_model_after_the_pick(monkeypatch, _isolate_hermes_home) -> None:
    from hermes_cli import tools_config

    offered: list = []

    def _choose_last(_title, choices, _default):
        offered.extend(choices)
        return len(choices) - 1

    monkeypatch.setattr(tools_config, "_prompt_choice", _choose_last)
    config: dict = {"stt": {"provider": "unitalk"}}

    tools_config._configure_stt_model("unitalk", config)

    assert offered == list(unitalk_plugin.MODELS)
    assert config["stt"]["unitalk"]["model"] == offered[-1]
