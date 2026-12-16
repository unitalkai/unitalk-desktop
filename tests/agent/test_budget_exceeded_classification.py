"""LiteLLM team budget walls arrive as HTTP 422 and must classify as billing."""

from __future__ import annotations

from agent.billing_links import build_billing_block, is_unitalk_inference_route
from agent.error_classifier import FailoverReason, classify_api_error


class _APIError(Exception):
    def __init__(self, message: str, status_code: int, body: dict):
        super().__init__(message)
        self.status_code = status_code
        self.body = body


_BUDGET_MESSAGE = (
    "HTTP 422: Budget has been exceeded! Team=org_3MhnmXd8yRfeFXoB91ZtP7Xzpxi "
    "Current cost: 1.8604183366651, Max budget: 1.85"
)


def test_422_budget_exceeded_is_billing_not_format_error():
    err = _APIError(_BUDGET_MESSAGE, 422, {"error": {"message": _BUDGET_MESSAGE}})
    classified = classify_api_error(
        err,
        provider="unitalk",
        model="gpt-5",
        base_url="https://llmgateway.unitalk.ai/v1",
    )
    assert classified.reason is FailoverReason.billing
    assert classified.retryable is False


def test_422_non_budget_validation_is_not_billing():
    message = "messages.0.role: Input should be 'user' or 'assistant'"
    err = _APIError(message, 422, {"error": {"message": message}})
    classified = classify_api_error(err, provider="custom", model="m")
    assert classified.reason is not FailoverReason.billing


def test_unitalk_budget_block_routes_to_in_app_credits():
    assert is_unitalk_inference_route("unitalk", "") is True
    assert is_unitalk_inference_route("", "https://llmgateway.unitalk.ai/v1") is True
    assert is_unitalk_inference_route("openai", "https://api.openai.com/v1") is False

    block = build_billing_block(
        provider="unitalk",
        base_url="https://llmgateway.unitalk.ai/v1",
        model="gpt-5",
    )
    assert block.is_nous is True
    assert block.provider_label == "Unitalk"
    assert block.billing_url is None
