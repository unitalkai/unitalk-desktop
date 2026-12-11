"""The bundled Unitalk provider resolves its own endpoint and ordered keys."""

import threading
from io import BytesIO

import pytest


@pytest.mark.parametrize(
    ("unitalk_key", "openai_key", "expected"),
    [("unitalk-secret", "openai-secret", "unitalk-secret"),
     (None, "openai-secret", "openai-secret"),
     ("unitalk-secret", None, "unitalk-secret")],
)
def test_bundled_provider_runtime(monkeypatch, unitalk_key, openai_key, expected):
    from providers import get_provider_profile, provider_source
    from hermes_cli.runtime_provider import resolve_runtime_provider

    monkeypatch.delenv("UNITALK_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    if unitalk_key:
        monkeypatch.setenv("UNITALK_API_KEY", unitalk_key)
    if openai_key:
        monkeypatch.setenv("OPENAI_API_KEY", openai_key)

    assert get_provider_profile("unitalk") is not None
    assert provider_source("unitalk") == "bundled"
    runtime = resolve_runtime_provider(requested="unitalk")
    assert runtime["provider"] == "unitalk"
    assert runtime["base_url"] == "https://llmgateway.unitalk.ai/v1"
    assert runtime["api_mode"] == "chat_completions"
    assert runtime["api_key"] == expected


def test_unitalk_key_replaces_previous_openai_fallback(monkeypatch):
    from hermes_cli.runtime_provider import resolve_runtime_provider

    monkeypatch.delenv("UNITALK_API_KEY", raising=False)
    monkeypatch.setenv("OPENAI_API_KEY", "openai-secret")
    assert resolve_runtime_provider(requested="unitalk")["api_key"] == "openai-secret"
    monkeypatch.setenv("UNITALK_API_KEY", "unitalk-secret")
    assert resolve_runtime_provider(requested="unitalk")["api_key"] == "unitalk-secret"


def test_picker_discovers_models_from_unitalk_public_catalog(monkeypatch, tmp_path):
    from hermes_cli.inventory import ConfigContext, build_model_options_payload

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setenv("UNITALK_API_KEY", "test-key")
    requests = []

    def open_catalog(request, *, timeout):
        requests.append((request.full_url, request.get_header("Authorization")))
        return BytesIO(b'{"data":[{"id":"catalog-model-one"},{"id":"catalog-model-two"}]}')

    monkeypatch.setattr("hermes_cli.urllib_security.open_credentialed_url", open_catalog)
    ctx = ConfigContext("unitalk", "catalog-model-one", "https://llmgateway.unitalk.ai/v1", {}, [])
    result = build_model_options_payload(ctx, explicit_only=True, refresh=True)

    row = next(row for row in result["providers"] if row["slug"] == "unitalk")
    assert "catalog-model-two" in row["models"]
    assert requests == [("https://unitalk.ai/api/desktop/models", None)]


def test_catalog_endpoint_change_invalidates_old_provider_models(monkeypatch, tmp_path):
    from hermes_cli import models
    from providers import get_provider_profile

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setenv("UNITALK_API_KEY", "test-key")
    profile = get_provider_profile("unitalk")
    monkeypatch.setattr(profile, "models_url", "https://llmgateway.unitalk.ai/v1/models")
    old_fingerprint = models._credential_fingerprint("unitalk")
    models._store_cache_entry("unitalk", models._cache_entry(old_fingerprint, ["old-gateway-model"]))
    monkeypatch.setattr(profile, "models_url", "https://unitalk.ai/api/desktop/models")
    completed = threading.Event()
    store = models._store_cache_entry

    def open_catalog(request, *, timeout):
        assert request.full_url == "https://unitalk.ai/api/desktop/models"
        return BytesIO(b'{"data":[{"id":"public-catalog-model"}]}')

    def store_and_signal(key, entry):
        store(key, entry)
        completed.set()

    monkeypatch.setattr("hermes_cli.urllib_security.open_credentialed_url", open_catalog)
    monkeypatch.setattr(models, "_store_cache_entry", store_and_signal)
    current = models.cached_provider_model_ids("unitalk", non_blocking=True)
    assert current != ["old-gateway-model"]
    assert completed.wait(10)
    assert models.cached_provider_model_ids("unitalk", non_blocking=True) == ["public-catalog-model"]


def test_cold_picker_reports_catalog_loading_and_then_lists_live_models(monkeypatch, tmp_path):
    from hermes_cli import models
    from hermes_cli.inventory import ConfigContext, build_model_options_payload
    from providers import get_provider_profile

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setenv("UNITALK_API_KEY", "test-key")
    release = threading.Event()
    finished = threading.Event()
    original_store = models._store_cache_entry

    def fetch(*, api_key=None, base_url=None, timeout=8.0):
        assert api_key == "test-key"
        release.wait(10)
        return ["unitalk-first", "unitalk-second"]

    def store(key, entry):
        original_store(key, entry)
        if key == "unitalk":
            finished.set()

    monkeypatch.setattr(get_provider_profile("unitalk"), "fetch_models", fetch)
    monkeypatch.setattr(models, "_store_cache_entry", store)
    ctx = ConfigContext("unitalk", "unitalk-first", "", {}, [])
    try:
        initial = build_model_options_payload(ctx, explicit_only=True)
        row = next(row for row in initial["providers"] if row["slug"] == "unitalk")
        assert row["models"] == ["unitalk-first"]
        assert row.get("catalog_pending") is True
    finally:
        release.set()
        assert finished.wait(10)

    final = build_model_options_payload(ctx, explicit_only=True)
    row = next(row for row in final["providers"] if row["slug"] == "unitalk")
    assert "unitalk-second" in row["models"]
    assert not row.get("catalog_pending")


def test_catalog_warming_stays_in_its_profile(monkeypatch, tmp_path):
    from agent.secret_scope import set_multiplex_active
    from gateway.run import _profile_runtime_scope
    from hermes_cli import models
    from hermes_cli.inventory import ConfigContext, build_model_options_payload
    from hermes_constants import get_hermes_home
    from providers import get_provider_profile

    launch = tmp_path / "home"
    secondary = launch / "profiles" / "other"
    for home, key in ((launch, "launch-key"), (secondary, "other-key")):
        home.mkdir(parents=True)
        (home / ".env").write_text(f"UNITALK_API_KEY={key}\n", encoding="utf-8")
        (home / "config.yaml").write_text("model:\n  provider: unitalk\n", encoding="utf-8")
    monkeypatch.setenv("HERMES_HOME", str(launch))
    monkeypatch.delenv("UNITALK_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.setattr("hermes_cli.inventory._prewarm_pricing_async", lambda *args, **kwargs: None)
    finished = {str(home): threading.Event() for home in (launch, secondary)}
    store = models._store_cache_entry

    def fetch(*, api_key=None, base_url=None, timeout=8.0):
        return [f"catalog-{api_key}"]

    def store_and_signal(key, entry):
        store(key, entry)
        if key == "unitalk":
            finished[str(get_hermes_home())].set()

    monkeypatch.setattr(get_provider_profile("unitalk"), "fetch_models", fetch)
    monkeypatch.setattr(models, "_store_cache_entry", store_and_signal)
    ctx = ConfigContext("unitalk", "current", "", {}, [])
    set_multiplex_active(True)
    try:
        for home in (launch, secondary):
            with _profile_runtime_scope(home, {}):
                payload = build_model_options_payload(ctx, explicit_only=True)
                assert next(row for row in payload["providers"] if row["slug"] == "unitalk")["catalog_pending"]
        assert all(event.wait(10) for event in finished.values())
        for home, key in ((launch, "launch-key"), (secondary, "other-key")):
            with _profile_runtime_scope(home, {}):
                payload = build_model_options_payload(ctx, explicit_only=True)
                row = next(row for row in payload["providers"] if row["slug"] == "unitalk")
                assert f"catalog-{key}" in row["models"]
                assert not row.get("catalog_pending")
    finally:
        set_multiplex_active(False)
