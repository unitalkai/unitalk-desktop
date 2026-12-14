from __future__ import annotations

from . import tools


def register(ctx) -> None:
    ctx.register_tool(
        name="email",
        toolset=tools.TOOLSET,
        schema=tools.EMAIL_SCHEMA,
        handler=tools.handle_email,
        check_fn=tools.mailbox_configured,
        description=tools.EMAIL_SCHEMA["description"],
        emoji="📧",
    )
    ctx.register_system_prompt_section("unitalk-mailbox", tools.system_prompt)
