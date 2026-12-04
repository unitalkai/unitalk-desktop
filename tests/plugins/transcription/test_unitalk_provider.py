"""Tests for the bundled Unitalk transcription plugin (speech-to-text through the Unitalk gateway).

Driven through ``transcribe_audio`` with real plugin discovery against a temp ``HERMES_HOME``; only
the OpenAI SDK client is faked, so the gateway request each customer's audio produces is asserted.
"""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import openai
import pytest
import hermes_yaml as yaml

import plugins.transcription.unitalk as unitalk_plugin
from speech.transcription.transcriber import transcribe_audio

REPO_ROOT = Path(__file__).resolve().parents[3]


@pytest.fixture(autouse=True)
def _isolation(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setenv("UNITALK_API_KEY", "sk-unitalk-test")
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("VOICE_TOOLS_OPENAI_KEY", raising=False)
    yield tmp_path


@pytest.fixture
def gateway(monkeypatch):
    """Fake ``openai.OpenAI``: records each client's key/URL and each transcription request."""
    calls: dict = {"clients": [], "requests": [], "raise": None}

    class _Transcriptions:
        def create(self, *, file, **kwargs):
            calls["requests"].append({"audio": file.read(), **kwargs})
            if calls["raise"] is not None:
                raise calls["raise"]
            return SimpleNamespace(text="  hello from the gateway  ")

    class _Client:
        def __init__(self, *, api_key=None, base_url=None, **_kwargs):
            calls["clients"].append({"api_key": api_key, "base_url": base_url})
            self.audio = SimpleNamespace(transcriptions=_Transcriptions())

        def close(self):
            pass

    monkeypatch.setattr(openai, "OpenAI", _Client)
    return calls


def _write_stt(home: Path, stt: dict) -> None:
    (home / "config.yaml").write_text(yaml.safe_dump({"stt": stt}), encoding="utf-8")


def _audio(home: Path) -> str:
    path = home / "voice.mp3"
    path.write_bytes(b"fake audio data")
    return str(path)


def test_voice_is_transcribed_on_the_gateway_with_the_unitalk_key(_isolation, gateway) -> None:
    picked = next(mid for mid in unitalk_plugin.MODELS if mid != unitalk_plugin.DEFAULT_MODEL)
    _write_stt(_isolation, {"provider": "unitalk", "language": "fr", "prompt": "Unitalk, Hermes",
                            "unitalk": {"model": picked}})

    result = transcribe_audio(_audio(_isolation))

    assert result["success"], result
    assert result["transcript"] == "hello from the gateway"
    assert result["provider"] == "unitalk"
    assert gateway["clients"] == [{"api_key": "sk-unitalk-test", "base_url": unitalk_plugin.GATEWAY_BASE_URL}]
    request = gateway["requests"][0]
    assert request["audio"] == b"fake audio data"
    assert (request["model"], request["language"], request["prompt"]) == (picked, "fr", "Unitalk, Hermes")


def test_an_unpinned_model_uses_the_default(_isolation, gateway) -> None:
    _write_stt(_isolation, {"provider": "unitalk"})

    assert transcribe_audio(_audio(_isolation))["success"]

    assert gateway["requests"][0]["model"] == unitalk_plugin.DEFAULT_MODEL


def test_without_a_unitalk_key_nothing_is_sent(_isolation, gateway, monkeypatch) -> None:
    monkeypatch.delenv("UNITALK_API_KEY")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-openai-elsewhere")
    _write_stt(_isolation, {"provider": "unitalk"})

    result = transcribe_audio(_audio(_isolation))

    assert not result["success"]
    assert gateway["clients"] == []


def test_a_gateway_failure_is_an_error_result_not_an_exception(_isolation, gateway) -> None:
    import httpx

    gateway["raise"] = openai.APIConnectionError(request=httpx.Request("POST", unitalk_plugin.GATEWAY_BASE_URL))
    _write_stt(_isolation, {"provider": "unitalk"})

    result = transcribe_audio(_audio(_isolation))

    assert not result["success"]
    assert result["transcript"] == ""
    assert result["error"]


def test_template_selects_this_backend_with_a_model_it_offers() -> None:
    template = yaml.safe_load((REPO_ROOT / "cli-config.yaml.example").read_text(encoding="utf-8"))
    provider = unitalk_plugin.UnitalkTranscriptionProvider()

    assert template["stt"]["provider"] == provider.name
    assert template["stt"]["unitalk"]["model"] in {row["id"] for row in provider.list_models()}
    assert provider.default_model() == unitalk_plugin.DEFAULT_MODEL
