"""Auth-failure tracking for HonchoSessionManager."""

from __future__ import annotations

import logging
import re
from typing import Any, Callable

from agent.redact import redact_sensitive_text as _redact_sensitive_text

logger = logging.getLogger("plugins.memory.honcho.session")


class HonchoAuthError(RuntimeError):
    """The proxy rejected the instance credential, not an empty memory result."""


_AUTH_ERROR_MARKERS = (
    "invalid or expired access token",
    "authentication failed",
    "unauthorized",
)

# A 401 in text counts only with HTTP context ("HTTP 401", "status 401"), never as a bare number.
_HTTP_401_RE = re.compile(r"\b(?:http|status(?:[ _]code)?\s*[:=]?)\s*401\b")


def _is_auth_error(exc: BaseException) -> bool:
    status = getattr(exc, "status_code", None) or getattr(exc, "status", None)
    if status == 401:
        return True
    # The transport reported a concrete non-auth status; trust it over text.
    if isinstance(status, int) and status not in (0, 401):
        return False
    text = str(exc).lower()
    if _HTTP_401_RE.search(text):
        return True
    return any(marker in text for marker in _AUTH_ERROR_MARKERS)


def _auth_error_message(exc: BaseException) -> str:
    return (f"Unitalk's Honcho proxy rejected the instance credential: {_redact_sensitive_text(str(exc), force=True)}. "
            "Check LITELLM_KEY_ID in the container environment or profile secret scope.")


class SessionAuthMixin:
    """Auth state + ``_authed_call`` for HonchoSessionManager (state lives in __init__)."""

    def _record_auth_failure(self, exc: BaseException) -> None:
        detail = _redact_sensitive_text(str(exc), force=True)
        if self._auth_failure is None:
            logger.error("Honcho authentication failed; memory sync and recall are paused: %s", detail)
        self._auth_failure = detail

    def _clear_auth_failure(self) -> None:
        if self._auth_failure is not None:
            logger.info("Honcho authentication recovered; memory sync and recall resumed")
            self._auth_failure = None
            self._auth_notice_emitted = False

    def pop_auth_notice(self) -> str | None:
        """Return the pending auth-failure message once; later calls return None."""
        if self._auth_failure is None or self._auth_notice_emitted:
            return None
        self._auth_notice_emitted = True
        return self._auth_failure

    def _authed_call(self, op_name: str, operation: Callable[[], Any]) -> Any:
        """Keep proxy authentication failures distinct from empty memory results."""
        try:
            result = operation()
        except HonchoAuthError:
            raise
        except Exception as e:
            if not _is_auth_error(e):
                raise
            logger.warning("Honcho %s hit an auth error: %s", op_name, _redact_sensitive_text(str(e), force=True))
            self._record_auth_failure(e)
            raise HonchoAuthError(_auth_error_message(e)) from e
        self._clear_auth_failure()
        return result
