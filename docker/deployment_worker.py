"""The headless Unitalk container's supervised deployment entry point."""

import base64
import fcntl
import hashlib
import hmac
import json
import os
import re
import signal
import stat
import sys
import threading
from contextlib import contextmanager
from pathlib import Path

from docker.deployment_install import Installer
from hermes_cli.env_loader import _capture_launch_environ, process_start_env_value
from hermes_constants import get_default_hermes_root
from plugins.unitalk_deploy.client import Client
from plugins.unitalk_deploy.worker import Worker

TRUST = Path("/etc/hermes/unitalk-deployment.json")
WHEELHOUSE = Path("/etc/hermes/unitalk-deployment-wheels")


def _trust(path):
    with path.open("rb") as handle:
        metadata = os.fstat(handle.fileno())
        if metadata.st_uid != 0 or metadata.st_mode & 0o022 or not stat.S_ISREG(metadata.st_mode):
            raise ValueError("deployment trust must be root-owned")
        data = json.loads(handle.read(16385))
    keys = {}
    for jwk in data["keys"]:
        kid = jwk["kid"]
        if (not re.fullmatch(r"[A-Za-z0-9._-]{1,128}", kid) or kid in keys
                or jwk.get("kty") != "OKP" or jwk.get("crv") != "Ed25519"
                or not re.fullmatch(r"[A-Za-z0-9_-]{43}", jwk["x"])):
            raise ValueError("invalid deployment trust key")
        keys[kid] = base64.urlsafe_b64decode(jwk["x"] + "=")
    if not keys:
        raise ValueError("missing deployment trust key")
    return data["origin"], keys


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
    try:
        origin, keys = _trust(TRUST)
        client = Client(origin)
    except (OSError, KeyError, TypeError, ValueError):
        print("[unitalk-deploy] invalid or missing worker trust configuration", file=sys.stderr)
        return 78

    root = get_default_hermes_root() / ".unitalk-deployment"
    os.umask(0o077)
    root.mkdir(mode=0o700, exist_ok=True)
    if root.is_symlink() or root.stat().st_mode & 0o077:
        return 78
    try:
        with _worker_lock(root):
            stopping = threading.Event()
            signal.signal(signal.SIGTERM, lambda *_: stopping.set())
            signal.signal(signal.SIGINT, lambda *_: stopping.set())
            Worker(client, keys, raw_key, root / "receipts.db", Installer(root, WHEELHOUSE)).run(stopping)
    except BlockingIOError:
        return 78
    finally:
        client.http.close()
    return 0
