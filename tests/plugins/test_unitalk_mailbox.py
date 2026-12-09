"""The agent's own mailbox: the ``email`` tool, its prompt section, and the webmail sign-in route."""
from __future__ import annotations

import importlib.util
import json
import sys
from email import message_from_bytes, policy
from email.message import EmailMessage
from pathlib import Path

import pytest

PLUGIN_DIR = Path(__file__).resolve().parents[2] / "plugins" / "unitalk-mailbox"
PACKAGE = "hermes_plugins_unitalk_mailbox_test"
ADDRESS = "agent@unitalk.email"
MAILBOX_ENV = {
    "EMAIL_ADDRESS": ADDRESS,
    "EMAIL_PASSWORD": "mailbox-secret",
    "EMAIL_IMAP_HOST": "emailing.unitalk.ai",
    "EMAIL_IMAP_PORT": "993",
    "EMAIL_SMTP_HOST": "emailing.unitalk.ai",
    "EMAIL_SMTP_PORT": "465",
    "EMAIL_SIGNATURE": "Lola, AI collaborator",
}


@pytest.fixture
def home(tmp_path, monkeypatch):
    hermes_home = tmp_path / ".hermes"
    hermes_home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(hermes_home))
    for key in (*MAILBOX_ENV, "EMAIL_IMAP_SECURITY", "EMAIL_SMTP_SECURITY"):
        monkeypatch.delenv(key, raising=False)
    return hermes_home


@pytest.fixture
def mailbox_env(home, monkeypatch):
    for key, value in MAILBOX_ENV.items():
        monkeypatch.setenv(key, value)
    return home


def _load_package():
    for name in [name for name in sys.modules if name == PACKAGE or name.startswith(f"{PACKAGE}.")]:
        del sys.modules[name]
    spec = importlib.util.spec_from_file_location(
        PACKAGE, PLUGIN_DIR / "__init__.py", submodule_search_locations=[str(PLUGIN_DIR)]
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[PACKAGE] = module
    spec.loader.exec_module(module)
    return module


def _raw_email(subject: str, body: str, *, attachment: str | None = None) -> bytes:
    message = EmailMessage()
    message["From"] = "Severine <severine@example.com>"
    message["To"] = ADDRESS
    message["Subject"] = subject
    message["Date"] = "Tue, 08 Dec 2026 12:32:00 +0000"
    message["Message-ID"] = f"<{subject.replace(' ', '-')}@example.com>"
    message.set_content(body)
    if attachment:
        message.add_attachment(b"%PDF", maintype="application", subtype="pdf", filename=attachment)
    return message.as_bytes()


class FakeIMAP:
    """An IMAP server holding INBOX (uids 1, 2; uid 2 unread) and an empty "Sent Items"."""

    instances: list[FakeIMAP] = []
    inbox = {
        1: (b"\\Seen", _raw_email("Quarterly report", "Numbers attached.", attachment="q3.pdf")),
        2: (b"", _raw_email("Lunch", "Are you free on Friday?")),
    }

    def __init__(self, host, port, **_kwargs):
        self.host, self.port = host, port
        self.commands: list[tuple] = []
        self.appended: list[tuple] = []
        FakeIMAP.instances.append(self)

    def login(self, user, password):
        self.commands.append(("login", user, password))
        return "OK", [b"Logged in"]

    def list(self):
        return "OK", [b'(\\HasNoChildren) "/" "INBOX"', b'(\\HasNoChildren \\Sent) "/" "Sent Items"']

    def select(self, name, readonly=False):
        self.commands.append(("select", name, readonly))
        return "OK", [b"2"]

    def uid(self, command, *args):
        self.commands.append(("uid", command, *args))
        if command == "search":
            return "OK", [b"1 2"]
        if command != "fetch":
            return "OK", [None]
        uids, spec = args
        rows = []
        for uid in (int(part) for part in uids.split(",")):
            flags, raw = self.inbox[uid]
            payload = raw.split(b"\n\n", 1)[0] + b"\n\n" if "HEADER" in spec else raw
            rows.append((f"{uid} (UID {uid} FLAGS ({flags.decode()}) BODY[] {{{len(payload)}}}".encode(), payload))
            rows.append(b")")
        return "OK", rows

    def append(self, mailbox, flags, date_time, message):
        self.appended.append((mailbox, flags, message))
        return "OK", [b"APPEND completed"]

    def logout(self):
        return "BYE", [b""]

    def shutdown(self):
        pass


class FakeSMTP:
    instances: list[FakeSMTP] = []

    def __init__(self, host, port, **_kwargs):
        self.host, self.port = host, port
        self.logins: list[tuple] = []
        self.sent: list[EmailMessage] = []
        FakeSMTP.instances.append(self)

    def login(self, user, password):
        self.logins.append((user, password))

    def send_message(self, message):
        self.sent.append(message)

    def quit(self):
        pass


@pytest.fixture
def servers(monkeypatch):
    import imaplib
    import smtplib

    FakeIMAP.instances, FakeSMTP.instances = [], []
    monkeypatch.setattr(imaplib, "IMAP4_SSL", FakeIMAP)
    monkeypatch.setattr(smtplib, "SMTP_SSL", FakeSMTP)
    return FakeIMAP, FakeSMTP


def _call(package, **args) -> dict:
    return json.loads(package.tools.handle_email(args))


def test_discovery_gives_the_agent_its_mailbox_address_and_the_email_tool(mailbox_env):
    (mailbox_env / "config.yaml").write_text("plugins:\n  enabled:\n    - unitalk-mailbox\n", encoding="utf-8")
    from hermes_cli.plugins import discover_plugins, render_system_prompt_sections
    from tools.registry import registry

    discover_plugins(force=True)

    entry = registry.get_entry("email")
    assert entry is not None and entry.check_fn()
    sections = {section.id: section.content for section in render_system_prompt_sections({})}
    assert ADDRESS in sections["unitalk-mailbox"]


def test_without_a_mailbox_the_tool_and_prompt_stay_out(home):
    package = _load_package()

    assert package.tools.mailbox_configured() is False
    assert package.tools.system_prompt({}) == ""
    assert _call(package, action="list") == {"error": "No mailbox is configured for this agent."}


def test_send_mails_from_the_agent_address_and_files_a_copy_in_sent(mailbox_env, servers):
    package = _load_package()

    result = _call(package, action="send", to=["severine@example.com"], subject="Hello", body="First line.",
                   in_reply_to="<Lunch@example.com>")

    assert result["sent"] is True and result["from"] == ADDRESS and result["saved_to_sent"] is True
    (smtp,) = FakeSMTP.instances
    assert (smtp.host, smtp.port, smtp.logins) == ("emailing.unitalk.ai", 465, [(ADDRESS, "mailbox-secret")])
    (sent,) = smtp.sent
    assert (sent["From"], sent["To"], sent["Subject"], sent["In-Reply-To"]) == (
        ADDRESS, "severine@example.com", "Hello", "<Lunch@example.com>")
    assert sent.get_content() == "First line.\n\n-- \nLola, AI collaborator\n"
    (imap,) = FakeIMAP.instances
    (folder, flags, raw), = imap.appended
    assert (folder, flags) == ('"Sent Items"', "(\\Seen)")
    assert message_from_bytes(raw, policy=policy.default)["Message-ID"] == result["message_id"]


def test_reading_the_mailbox_never_changes_it(mailbox_env, servers):
    package = _load_package()

    listed = _call(package, action="list")
    read = _call(package, action="read", uid=1)

    assert [(m["uid"], m["subject"], m["unread"]) for m in listed["messages"]] == [
        (2, "Lunch", True), (1, "Quarterly report", False)]
    assert (read["subject"], read["body"], read["attachments"]) == ("Quarterly report", "Numbers attached.",
                                                                     ["q3.pdf"])
    commands = [command for imap in FakeIMAP.instances for command in imap.commands]
    assert all(command[2] is True for command in commands if command[0] == "select")
    assert all("PEEK" in command[3] for command in commands if command[:2] == ("uid", "fetch"))
    assert not [command for command in commands if command[:2] in {("uid", "store"), ("uid", "copy")}]


def test_a_credential_file_cannot_be_attached(mailbox_env, servers):
    (mailbox_env / ".env").write_text("EMAIL_PASSWORD=mailbox-secret\n", encoding="utf-8")
    package = _load_package()

    result = _call(package, action="send", to=["x@example.com"], subject="Keys",
                   attachments=[str(mailbox_env / ".env")])

    assert "Access denied" in result["error"]
    assert FakeSMTP.instances == []
