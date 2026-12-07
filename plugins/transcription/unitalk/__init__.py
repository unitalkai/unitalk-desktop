"""Unitalk speech-to-text: transcription models served by the Unitalk LiteLLM gateway.

The gateway's ``/v1/audio/transcriptions`` is OpenAI-compatible and bills the customer's own
``UNITALK_API_KEY``. The built-in ``openai`` provider cannot serve it: it reads only OpenAI key
variables, and a key from ``.env`` always goes to api.openai.com. So this backend reuses the
built-in OpenAI-shaped transcription call (container transcode retry, language and prompt hints)
with the Unitalk key and gateway URL.

Every catalog model was verified end to end with ``language`` and ``prompt``; Deepgram ignores the
prompt. The gateway's live transcription socket does not work, so this backend is file-based and
``stt.streaming`` falls back to transcribing the finished recording.
Selection: ``stt.unitalk.model`` (any gateway id, sent verbatim) → default.
"""

from __future__ import annotations

from typing import Any, Optional

from agent.secret_scope import get_secret
from agent.transcription_provider import TranscriptionProvider

GATEWAY_BASE_URL = "https://llmgateway.unitalk.ai/v1"
KEY_ENV = "UNITALK_API_KEY"
DEFAULT_MODEL = "gpt-4o-transcribe"

MODELS: dict[str, dict[str, str]] = {
    "gpt-4o-transcribe": {"display": "GPT-4o Transcribe", "strengths": "Default — best accuracy and punctuation"},
    "deepgram/nova-3": {"display": "Deepgram Nova 3", "strengths": "Fast and low cost"},
    "deepgram/nova": {"display": "Deepgram Nova", "strengths": "Previous Deepgram generation"},
}


def _api_key() -> str:
    return (get_secret(KEY_ENV, "") or "").strip()


class UnitalkTranscriptionProvider(TranscriptionProvider):
    """Unitalk gateway ``audio.transcriptions`` backend."""

    @property
    def name(self) -> str:
        return "unitalk"

    @property
    def display_name(self) -> str:
        return "Unitalk"

    def is_available(self) -> bool:
        return bool(_api_key())

    def list_models(self) -> list[dict[str, Any]]:
        return [{"id": model_id, **meta} for model_id, meta in MODELS.items()]

    def get_setup_schema(self) -> dict[str, Any]:
        return {
            "name": "Unitalk", "badge": "paid",
            "tag": "GPT-4o Transcribe, Deepgram Nova — billed to your Unitalk credits",
            "env_vars": [{"key": KEY_ENV, "prompt": "Unitalk API key", "url": "https://unitalk.ai"}],
        }

    def transcribe(
        self, file_path: str, *, model: Optional[str] = None, language: Optional[str] = None, **extra: Any,
    ) -> dict[str, Any]:
        from speech.transcription.cloud import _transcribe_openai

        api_key = _api_key()
        if not api_key:
            return {"success": False, "transcript": "", "provider": self.name,
                    "error": f"{KEY_ENV} not set. Sign in to Unitalk or add {KEY_ENV} to .env."}
        prompt = extra.get("prompt")
        return _transcribe_openai(
            file_path, (model or "").strip() or DEFAULT_MODEL, api_key=api_key, base_url=GATEWAY_BASE_URL,
            provider_label=self.name, language=language, prompt=prompt if isinstance(prompt, str) else None)


def register(ctx) -> None:
    """Plugin entry point — wire ``UnitalkTranscriptionProvider`` into the registry."""
    ctx.register_transcription_provider(UnitalkTranscriptionProvider())
