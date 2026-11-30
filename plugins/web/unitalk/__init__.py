"""Unitalk web search plugin — bundled, auto-loaded."""
from __future__ import annotations
from plugins.web.unitalk.provider import UnitalkWebSearchProvider


def register(ctx) -> None:
    ctx.register_web_search_provider(UnitalkWebSearchProvider())
