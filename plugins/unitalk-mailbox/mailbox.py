"""IMAP/SMTP for the agent's mailbox; reads use BODY.PEEK so the gateway still sees new mail as unread."""
from __future__ import annotations

import imaplib
import mimetypes
import re
import smtplib
import ssl
import time
from dataclasses import dataclass
from email import message_from_bytes, policy
from email.message import EmailMessage
from email.utils import formatdate, getaddresses, make_msgid
from html import unescape
from pathlib import Path

from agent.file_safety import raise_if_read_blocked
from agent.secret_scope import get_secret_str

TIMEOUT_SECONDS = 30
MAX_LIST = 50
MAX_BODY_CHARS = 20_000
MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024
SENT_FALLBACKS = ("Sent Items", "Sent")
_LIST_LINE = re.compile(rb'\((?P<flags>[^)]*)\) (?:"[^"]*"|NIL) (?P<name>.+)')
_TAGS = re.compile(r"<[^>]+>")
_BLANK_LINES = re.compile(r"\n{3,}")


class MailboxError(Exception):
    """A failure worth showing to the model as-is."""


@dataclass(frozen=True)
class Account:
    address: str
    password: str
    imap_host: str
    imap_port: int
    imap_tls: bool
    smtp_host: str
    smtp_port: int
    smtp_tls: bool
    signature: str


def _port(name: str, default: int) -> int:
    raw = get_secret_str(name).strip()
    return int(raw) if raw.isdigit() else default


def _implicit_tls(name: str, port: int, implicit_port: int) -> bool:
    mode = get_secret_str(name).strip().lower()
    return mode in {"tls", "ssl", "implicit"} if mode else port == implicit_port


def load_account() -> Account | None:
    """The mailbox the EMAIL_* keys describe, or None when it cannot send mail."""
    address = get_secret_str("EMAIL_ADDRESS").strip()
    password = get_secret_str("EMAIL_PASSWORD")
    smtp_host = get_secret_str("EMAIL_SMTP_HOST").strip()
    if not (address and password and smtp_host):
        return None
    imap_port, smtp_port = _port("EMAIL_IMAP_PORT", 993), _port("EMAIL_SMTP_PORT", 587)
    return Account(
        address=address, password=password,
        imap_host=get_secret_str("EMAIL_IMAP_HOST").strip(), imap_port=imap_port,
        imap_tls=_implicit_tls("EMAIL_IMAP_SECURITY", imap_port, 993),
        smtp_host=smtp_host, smtp_port=smtp_port,
        smtp_tls=_implicit_tls("EMAIL_SMTP_SECURITY", smtp_port, 465),
        signature=get_secret_str("EMAIL_SIGNATURE").strip(),
    )


def _imap(account: Account) -> imaplib.IMAP4:
    if not account.imap_host:
        raise MailboxError("Reading mail is not set up for this mailbox (EMAIL_IMAP_HOST is empty).")
    context = ssl.create_default_context()
    if account.imap_tls:
        imap = imaplib.IMAP4_SSL(account.imap_host, account.imap_port, ssl_context=context, timeout=TIMEOUT_SECONDS)
    else:
        imap = imaplib.IMAP4(account.imap_host, account.imap_port, timeout=TIMEOUT_SECONDS)
        imap.starttls(ssl_context=context)
    try:
        imap.login(account.address, account.password)
    except imaplib.IMAP4.error as exc:
        imap.shutdown()
        raise MailboxError(f"The mail server refused the mailbox login: {exc}") from exc
    return imap


def _close(imap: imaplib.IMAP4) -> None:
    try:
        imap.logout()
    except (imaplib.IMAP4.error, OSError):
        imap.shutdown()


def _quote(name: str) -> str:
    return '"' + name.replace("\\", "\\\\").replace('"', '\\"') + '"'


def _folder_names(imap: imaplib.IMAP4) -> list[tuple[str, str]]:
    status, lines = imap.list()
    folders = []
    for line in lines if status == "OK" else []:
        match = _LIST_LINE.match(line) if isinstance(line, bytes) else None
        if match:
            name = match.group("name").decode("utf-8", "replace").strip()
            folders.append((match.group("flags").decode("ascii", "replace"), name.strip('"')))
    return folders


def _sent_folder(imap: imaplib.IMAP4) -> str | None:
    folders = _folder_names(imap)
    for flags, name in folders:
        if "\\Sent" in flags.split():
            return name
    names = {name for _, name in folders}
    return next((name for name in SENT_FALLBACKS if name in names), None)


def _open_folder(imap: imaplib.IMAP4, folder: str) -> None:
    name = "INBOX" if folder == "inbox" else _sent_folder(imap)
    if name is None:
        raise MailboxError("This mailbox has no Sent folder.")
    status, detail = imap.select(_quote(name), readonly=True)
    if status != "OK":
        raise MailboxError(f"Could not open the {folder} folder: {detail}")


def _header(message, name: str) -> str:
    return str(message.get(name, "") or "")


def _text_body(message) -> str:
    part = message.get_body(preferencelist=("plain", "html"))
    if part is None:
        return ""
    text = part.get_content()
    if part.get_content_type() == "text/html":
        text = unescape(_TAGS.sub("", re.sub(r"(?i)<br\s*/?>|</p>", "\n", text)))
    return _BLANK_LINES.sub("\n\n", text).strip()


def list_messages(account: Account, folder: str, limit: int) -> list[dict]:
    """The newest ``limit`` messages of ``folder``, newest first."""
    imap = _imap(account)
    try:
        _open_folder(imap, folder)
        status, data = imap.uid("search", "ALL")
        uids = sorted((int(uid) for uid in data[0].split()), reverse=True)[:limit] if status == "OK" and data[0] else []
        if not uids:
            return []
        status, rows = imap.uid(
            "fetch", ",".join(map(str, uids)),
            "(FLAGS BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE MESSAGE-ID)])",
        )
        found = {}
        for row in rows if status == "OK" else []:
            if not isinstance(row, tuple):
                continue
            meta = row[0].decode("ascii", "replace")
            uid = re.search(r"UID (\d+)", meta)
            if uid is None:
                continue
            headers = message_from_bytes(row[1], policy=policy.default)
            found[int(uid.group(1))] = {
                "uid": int(uid.group(1)), "from": _header(headers, "From"), "to": _header(headers, "To"),
                "subject": _header(headers, "Subject"), "date": _header(headers, "Date"),
                "message_id": _header(headers, "Message-ID"), "unread": "\\Seen" not in meta,
            }
        return [found[uid] for uid in uids if uid in found]
    finally:
        _close(imap)


def read_message(account: Account, folder: str, uid: int) -> dict:
    """One message's headers, text body and attachment names."""
    imap = _imap(account)
    try:
        _open_folder(imap, folder)
        status, rows = imap.uid("fetch", str(uid), "(BODY.PEEK[])")
        raw = next((row[1] for row in rows if isinstance(row, tuple)), None) if status == "OK" else None
        if raw is None:
            raise MailboxError(f"No message with uid {uid} in {folder}.")
    finally:
        _close(imap)
    message = message_from_bytes(raw, policy=policy.default)
    body = _text_body(message)
    return {
        "uid": uid, "from": _header(message, "From"), "to": _header(message, "To"), "cc": _header(message, "Cc"),
        "subject": _header(message, "Subject"), "date": _header(message, "Date"),
        "message_id": _header(message, "Message-ID"),
        "body": body[:MAX_BODY_CHARS], "body_truncated": len(body) > MAX_BODY_CHARS,
        "attachments": [part.get_filename() or "unnamed" for part in message.iter_attachments()],
    }


def _recipients(values: list[str]) -> list[str]:
    addresses = [address for _, address in getaddresses(values) if "@" in address]
    if len(addresses) != len([v for v in values if v.strip()]):
        raise MailboxError(f"Not a valid email address list: {', '.join(values)}")
    return addresses


def _attach(message: EmailMessage, paths: list[str]) -> None:
    total = 0
    for raw in paths:
        path = Path(raw).expanduser()
        try:
            raise_if_read_blocked(str(path))
        except ValueError as exc:
            raise MailboxError(str(exc)) from exc
        if not path.is_file():
            raise MailboxError(f"Attachment not found: {raw}")
        data = path.read_bytes()
        total += len(data)
        if total > MAX_ATTACHMENT_BYTES:
            raise MailboxError("Attachments are larger than 20 MB in total.")
        kind, _ = mimetypes.guess_type(path.name)
        maintype, subtype = (kind or "application/octet-stream").split("/", 1)
        message.add_attachment(data, maintype=maintype, subtype=subtype, filename=path.name)


def build_message(account: Account, *, to: list[str], cc: list[str], subject: str, body: str,
                  attachments: list[str], in_reply_to: str) -> EmailMessage:
    message = EmailMessage()
    message["From"] = account.address
    message["To"] = ", ".join(_recipients(to))
    if cc:
        message["Cc"] = ", ".join(_recipients(cc))
    message["Subject"] = subject
    message["Date"] = formatdate(localtime=True)
    message["Message-ID"] = make_msgid(domain=account.address.rsplit("@", 1)[-1])
    if in_reply_to:
        message["In-Reply-To"] = in_reply_to
        message["References"] = in_reply_to
    message.set_content(f"{body}\n\n-- \n{account.signature}" if account.signature else body)
    _attach(message, attachments)
    return message


def _smtp_send(account: Account, message: EmailMessage) -> None:
    context = ssl.create_default_context()
    if account.smtp_tls:
        smtp = smtplib.SMTP_SSL(account.smtp_host, account.smtp_port, context=context, timeout=TIMEOUT_SECONDS)
    else:
        smtp = smtplib.SMTP(account.smtp_host, account.smtp_port, timeout=TIMEOUT_SECONDS)
    try:
        if not account.smtp_tls:
            smtp.starttls(context=context)
        smtp.login(account.address, account.password)
        smtp.send_message(message)
    except smtplib.SMTPAuthenticationError as exc:
        raise MailboxError(f"The mail server refused the mailbox login: {exc}") from exc
    finally:
        try:
            smtp.quit()
        except (smtplib.SMTPException, OSError):
            smtp.close()


def _save_to_sent(account: Account, message: EmailMessage) -> bool:
    if not account.imap_host:
        return False
    imap = _imap(account)
    try:
        folder = _sent_folder(imap)
        if folder is None:
            return False
        status, _ = imap.append(_quote(folder), "(\\Seen)", imaplib.Time2Internaldate(time.time()),
                                message.as_bytes(policy=policy.SMTP))
        return status == "OK"
    finally:
        _close(imap)


def send_message(account: Account, message: EmailMessage) -> dict:
    """Send ``message``, then file a copy in the Sent folder so webmail shows it."""
    _smtp_send(account, message)
    try:
        saved = _save_to_sent(account, message)
    except (MailboxError, OSError, imaplib.IMAP4.error):
        saved = False
    return {"sent": True, "from": account.address, "message_id": message["Message-ID"], "saved_to_sent": saved}
