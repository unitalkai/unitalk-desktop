"""The headless Unitalk container's supervised deployment entry point."""

import fcntl
import hashlib
import hmac
import os
import re
import signal
import threading
from contextlib import contextmanager
from pathlib import Path

from docker.deployment_install import Installer
from hermes_cli.env_loader import _capture_launch_environ, process_start_env_value
from hermes_cli.version_info import get_version_info
from hermes_constants import get_default_hermes_root
from plugins.unitalk_deploy.client import Client
from plugins.unitalk_deploy.worker import Worker

CONTROL_PLANE_ORIGIN = "https://unitalk.ai"
WHEELHOUSE = Path("/etc/hermes/unitalk-deployment-wheels")


@contextmanager
def _worker_lock(root):
    fd = os.open(root / "worker.lock", os.O_WRONLY | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def main():
    _capture_launch_environ()
    raw_key = process_start_env_value("UNITALK_API_KEY") or ""
    key_id = process_start_env_value("LITELLM_KEY_ID") or ""
    os.environ.pop("UNITALK_API_KEY", None)
    os.environ.pop("LITELLM_KEY_ID", None)
    if (not re.fullmatch(r"[!-~]{1,1024}", raw_key) or not re.fullmatch(r"[0-9a-f]{64}", key_id)
            or not hmac.compare_digest(hashlib.sha256(raw_key.encode()).hexdigest(), key_id)):
        return 78
    root = get_default_hermes_root() / ".unitalk-deployment"
    os.umask(0o077)
    root.mkdir(mode=0o700, exist_ok=True)
    if root.is_symlink() or root.stat().st_mode & 0o077:
        return 78
    version = get_version_info().base_version
    client = Client(CONTROL_PLANE_ORIGIN, hermes_version=None if version == "unknown" else version)
    try:
        with _worker_lock(root):
            stopping = threading.Event()
            signal.signal(signal.SIGTERM, lambda *_: stopping.set())
            signal.signal(signal.SIGINT, lambda *_: stopping.set())
            Worker(client, raw_key, root / "receipts.db", Installer(root, WHEELHOUSE)).run(stopping)
    except BlockingIOError:
        return 78
    finally:
        client.http.close()
    return 0
