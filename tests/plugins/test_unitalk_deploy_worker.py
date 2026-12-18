"""Replay Personal's v1 contract through the worker against an offline control plane."""

import base64
import hashlib
import ipaddress
import json
import ssl
import threading
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from plugins.unitalk_deploy.client import BASE, Client, ControlPlaneError
from plugins.unitalk_deploy.worker import Worker


class OfflinePlane:
    def __init__(self, vector):
        self.vector = vector
        self.result = None
        self.drop_ack = False
        self.artifacts = 0
        self.token = "hdep1_" + "a" * 64
        self.delivered = False
        self.issued_keys = [[vector["public_jwk"]]]
        self.sessions = 0

    def __call__(self, request):
        assert request.url.host == "control.example"
        path = request.url.path.removeprefix(BASE)
        bearer = request.headers["authorization"]
        if path == "/session":
            if bearer != f"Bearer {self.vector['session']['raw_key']}":
                return httpx.Response(401)
            keys = self.issued_keys[min(self.sessions, len(self.issued_keys) - 1)]
            self.sessions += 1
            return httpx.Response(200, json={
                "access_token": self.token, "expires_at": self.vector["now"] + 600,
                "target": self.vector["payload"]["target"],
                "signing_keys": keys,
            })
        assert bearer == f"Bearer {self.token}"
        if path == "/jobs/claim":
            if self.delivered:
                return httpx.Response(204)
            self.delivered = True
            return httpx.Response(200, json={"job_jws": self.vector["job_jws"]})
        if path == "/jobs/fixture-job/artifact":
            self.artifacts += 1
            return httpx.Response(200, content=b"fixture bytes")
        assert path == "/jobs/fixture-job/result"
        body = json.loads(request.content)
        assert self.result in (None, body)
        self.result = body
        if self.drop_ack:
            self.drop_ack = False
            raise httpx.ReadError("ack dropped")
        return httpx.Response(204)


@pytest.fixture
def plane():
    path = Path(__file__).parents[1] / "fixtures" / "unitalk_deploy" / "v1-job.json"
    return OfflinePlane(json.loads(path.read_text(encoding="utf-8")))


def _worker(plane, tmp_path, installer):
    config = plane.vector
    client = Client("https://control.example", transport=httpx.MockTransport(plane), clock=lambda: config["now"])
    return Worker(client, config["session"]["raw_key"], tmp_path / "journal.db", installer,
                  clock=lambda: config["now"])


def test_ack_loss_and_duplicate_delivery_do_not_reapply(plane, tmp_path):
    installs = []

    def install(job, artifact, mark_started):
        assert artifact == b"fixture bytes"
        mark_started()
        installs.append(job.job_id)
        return "verified"

    plane.drop_ack = True
    worker = _worker(plane, tmp_path, install)
    with pytest.raises(ControlPlaneError):
        worker.poll()
    worker.db.close()
    restarted = _worker(plane, tmp_path, install)
    plane.delivered = False
    assert restarted.poll()
    assert plane.result == plane.vector["result"]
    assert installs == ["fixture-job"] and plane.artifacts == 1


def test_interrupted_write_reports_reconciliation(plane, tmp_path):
    def interrupted(job, artifact, mark_started):
        mark_started()
        raise KeyboardInterrupt

    worker = _worker(plane, tmp_path, interrupted)
    with pytest.raises(KeyboardInterrupt):
        worker.poll()
    worker.db.close()
    restarted = _worker(plane, tmp_path, interrupted)
    assert not restarted.poll()
    assert plane.result["outcome"] == "needs_reconciliation"
    assert plane.artifacts == 1


def test_worker_refreshes_session_keys_before_applying_a_job_signed_by_a_new_kid(plane, tmp_path):
    plane.issued_keys.insert(0, [{**plane.vector["public_jwk"], "kid": "previous-key"}])

    def install(job, artifact, mark_started):
        mark_started()
        return "verified"

    assert _worker(plane, tmp_path, install).poll()
    assert plane.sessions == 2
    assert plane.result == plane.vector["result"]


def test_worker_does_not_claim_without_a_session_signing_key(plane, tmp_path):
    plane.issued_keys = [[]]
    worker = _worker(plane, tmp_path, lambda *_: pytest.fail("no job should be applied"))
    with pytest.raises(ControlPlaneError):
        worker.poll()
    assert not plane.delivered


@pytest.mark.platforms("linux")
def test_container_bootstrap_polls_unitalk_without_a_flag_or_trust_file(plane, tmp_path, monkeypatch):
    from docker import deployment_worker
    from hermes_cli import env_loader

    raw_key = plane.vector["session"]["raw_key"]
    monkeypatch.setattr(env_loader, "_LAUNCH_ENVIRON", None)
    monkeypatch.setenv("UNITALK_API_KEY", raw_key)
    monkeypatch.setenv("LITELLM_KEY_ID", hashlib.sha256(raw_key.encode()).hexdigest())
    monkeypatch.delenv("UNITALK_DEPLOYMENT_WORKER", raising=False)
    monkeypatch.setattr(deployment_worker, "get_default_hermes_root", lambda: tmp_path)
    monkeypatch.setattr(deployment_worker, "get_version_info", lambda: SimpleNamespace(base_version="2.0.40"))
    monkeypatch.setattr(deployment_worker.os, "umask", lambda _: None)
    monkeypatch.setattr(deployment_worker.signal, "signal", lambda *_: None)
    plane.delivered = True
    paths = []

    def transport(request):
        assert str(request.url).startswith("https://unitalk.ai/")
        paths.append(request.url.path)
        expected = "2.0.40" if request.url.path == BASE + "/session" else None
        assert request.headers.get("x-hermes-version") == expected
        config_key = request.headers.get("x-hermes-config-key")
        if expected:
            assert "=" not in config_key
            der = base64.urlsafe_b64decode(config_key + "=" * (-len(config_key) % 4))
            public_key = serialization.load_der_public_key(der)
            assert isinstance(public_key, rsa.RSAPublicKey)
            assert public_key.key_size == 2048 and public_key.public_numbers().e == 65537
        else:
            assert config_key is None
        return plane(httpx.Request(request.method, request.url.copy_with(host="control.example"),
                                   headers=request.headers))

    monkeypatch.setattr(deployment_worker, "Client", lambda origin, **kwargs: Client(
        origin, transport=httpx.MockTransport(transport), clock=lambda: plane.vector["now"], **kwargs,
    ))
    monkeypatch.setattr(Worker, "run", lambda worker, _: worker.poll())
    assert deployment_worker.main() == 0
    assert paths == [BASE + "/session", BASE + "/jobs/claim"]


def test_bad_bearers_and_redirects_are_rejected(plane):
    client = Client("https://control.example", transport=httpx.MockTransport(plane))
    for bearer in plane.vector["session"]["rejected_bearers"]:
        with pytest.raises(ControlPlaneError) as err:
            client.session(bearer)
        assert err.value.status == 401

    def redirect(request):
        assert request.url.host == "control.example"
        return httpx.Response(302, headers={"location": "https://different.example"})

    client = Client("https://control.example", transport=httpx.MockTransport(redirect))
    with pytest.raises(ControlPlaneError):
        client.session("example")


def test_worker_opens_session_and_polls_over_verified_tls(plane, tmp_path):
    key = Ed25519PrivateKey.generate()
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "loopback fixture")])
    now = datetime.now(UTC)
    certificate = (
        x509.CertificateBuilder().subject_name(name).issuer_name(name)
        .public_key(key.public_key()).serial_number(1)
        .not_valid_before(now - timedelta(days=1)).not_valid_after(now + timedelta(days=1))
        .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), False)
        .sign(key, None)
    )
    cert_file, key_file = tmp_path / "cert.pem", tmp_path / "key.pem"
    cert_file.write_bytes(certificate.public_bytes(serialization.Encoding.PEM))
    key_file.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                           serialization.NoEncryption()))
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(cert_file, key_file)
    stopping = threading.Event()
    plane.delivered = True
    paths = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            paths.append(self.path)
            response = plane(httpx.Request("POST", f"https://control.example{self.path}",
                                           headers={"Authorization": self.headers["Authorization"]}))
            self.send_response(response.status_code)
            self.end_headers()
            self.wfile.write(response.content)
            if self.path == BASE + "/jobs/claim":
                stopping.set()

        def log_message(self, *_args):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        server.socket = tls.wrap_socket(server.socket, server_side=True)
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        try:
            origin = f"https://127.0.0.1:{server.server_port}"
            with Client(origin).http as http:
                with pytest.raises(httpx.ConnectError):
                    http.post(BASE + "/session")
            trust = ssl.create_default_context(cafile=str(cert_file))
            client = Client(origin, transport=httpx.HTTPTransport(verify=trust), clock=lambda: plane.vector["now"])
            worker = Worker(client, plane.vector["session"]["raw_key"], tmp_path / "tls-journal.db",
                            lambda *_: pytest.fail("no work"), clock=lambda: plane.vector["now"])
            assert worker.poll() is False
            assert stopping.wait(2)
            client.http.close()
        finally:
            server.shutdown()
            thread.join()
    assert paths == [BASE + "/session", BASE + "/jobs/claim"]
