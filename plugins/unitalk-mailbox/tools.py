from __future__ import annotations

import imaplib
import smtplib
import ssl
from typing import Any, Mapping

from tools.registry import tool_error, tool_result

from . import mailbox

TOOLSET = "email"
DEFAULT_LIST = 10

EMAIL_SCHEMA = {
    "name": "email",
    "description": (
        "Your own mailbox. action=send sends an email from your address; action=list shows the newest "
        "messages in the inbox or sent folder; action=read returns one message (by uid from list) with its "
        "text and attachment names. Reading never marks mail as read."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "action": {"type": "string", "enum": ["send", "list", "read"]},
            "to": {"type": "array", "items": {"type": "string"}, "description": "send: recipient addresses."},
            "cc": {"type": "array", "items": {"type": "string"}, "description": "send: optional Cc addresses."},
            "subject": {"type": "string", "description": "send: subject line."},
            "body": {"type": "string", "description": "send: plain-text body."},
            "attachments": {
                "type": "array", "items": {"type": "string"},
                "description": "send: optional absolute paths of files to attach.",
            },
            "in_reply_to": {
                "type": "string",
                "description": "send: the message_id of the email being answered, to keep the thread.",
            },
            "folder": {"type": "string", "enum": ["inbox", "sent"], "description": "list/read: default inbox."},
            "limit": {"type": "integer", "minimum": 1, "maximum": mailbox.MAX_LIST,
                      "description": f"list: how many messages, default {DEFAULT_LIST}."},
            "uid": {"type": "integer", "description": "read: the message uid from list."},
        },
        "required": ["action"],
    },
}


def mailbox_configured() -> bool:
    return mailbox.load_account() is not None


def system_prompt(_session: Mapping[str, Any]) -> str:
    account = mailbox.load_account()
    if account is None:
        return ""
    return (
        f"You have your own email address: {account.address}. Use the email tool to send email from it and to "
        "check what arrives in it. When the user asks you to send an email without naming an account, send it "
        "from this address. If the user has also connected another email account (for example Gmail through "
        "Apps) and it is unclear which one they mean, ask before sending. Confirm the recipient, subject and "
        "content before sending unless the user already gave them."
    )


def _strings(value: Any) -> list[str]:
    if isinstance(value, str):
        return [value] if value.strip() else []
    return [str(item) for item in value or [] if str(item).strip()]


def _send(account: mailbox.Account, args: dict[str, Any]) -> str:
    to = _strings(args.get("to"))
    subject = str(args.get("subject") or "").strip()
    if not to or not subject:
        return tool_error("send needs at least one 'to' address and a 'subject'.")
    message = mailbox.build_message(
        account, to=to, cc=_strings(args.get("cc")), subject=subject, body=str(args.get("body") or ""),
        attachments=_strings(args.get("attachments")), in_reply_to=str(args.get("in_reply_to") or "").strip(),
    )
    return tool_result(mailbox.send_message(account, message))


def _folder(args: dict[str, Any]) -> str:
    return "sent" if args.get("folder") == "sent" else "inbox"


def _list(account: mailbox.Account, args: dict[str, Any]) -> str:
    try:
        limit = min(max(int(args.get("limit") or DEFAULT_LIST), 1), mailbox.MAX_LIST)
    except (TypeError, ValueError):
        return tool_error("'limit' must be a number.")
    messages = mailbox.list_messages(account, _folder(args), limit)
    return tool_result({"mailbox": account.address, "folder": _folder(args), "messages": messages})


def _read(account: mailbox.Account, args: dict[str, Any]) -> str:
    try:
        uid = int(args["uid"])
    except (KeyError, TypeError, ValueError):
        return tool_error("read needs the message 'uid' from list.")
    return tool_result(mailbox.read_message(account, _folder(args), uid))


_ACTIONS = {"send": _send, "list": _list, "read": _read}


def handle_email(args: dict[str, Any], **_kw: Any) -> str:
    action = _ACTIONS.get(str(args.get("action") or ""))
    if action is None:
        return tool_error("action must be one of: send, list, read.")
    account = mailbox.load_account()
    if account is None:
        return tool_error("No mailbox is configured for this agent.")
    try:
        return action(account, args)
    except mailbox.MailboxError as exc:
        return tool_error(str(exc))
    except (OSError, ssl.SSLError, imaplib.IMAP4.error, smtplib.SMTPException) as exc:
        return tool_error(f"The mail server could not be reached or refused the request: {exc}")
