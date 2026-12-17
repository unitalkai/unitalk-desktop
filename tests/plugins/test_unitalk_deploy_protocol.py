"""Verify the Personal signing vector and reject malformed local variations."""

import base64
import json
from pathlib import Path

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from plugins.unitalk_deploy.protocol import InvalidJob, Target, verify_job


def _segment(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


@pytest.fixture
def signed_job():
    key = Ed25519PrivateKey.from_private_bytes(bytes(range(32)))
    public = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    payload = {
        "v": 1, "aud": "unitalk-hermes-deployment-worker", "job_id": "job_1",
        "lease_id": "lease_1", "target": {"instance_id": "instance", "pool_agent_id": "agent"},
        "profile": "equinet-a1-icp-discovery",
        "package": {"kind": "profile", "release_id": "release", "package_id": "equinet-a1",
                    "version": "1.0.0", "artifact_sha256": "a" * 64},
        "settings": {}, "iat": 100, "exp": 200,
    }

    def sign(data=payload, header=None):
        header = header or {"alg": "EdDSA", "kid": "fixture"}
        encoded = ".".join(_segment(json.dumps(part, separators=(",", ":")).encode()) for part in (header, data))
        return encoded + "." + _segment(key.sign(encoded.encode("ascii")))

    return payload, sign, {"fixture": public}


def test_verifies_job_for_session(signed_job):
    payload, sign, keys = signed_job
    job = verify_job(sign(), keys, Target("instance", "agent"), now=150)
    assert job.job_id == payload["job_id"]
    assert job.package.artifact_sha256 == payload["package"]["artifact_sha256"]
    assert job.settings == {}
    with pytest.raises(TypeError):
        job.settings["enabled"] = True


def test_personal_interoperability_fixture():
    path = Path(__file__).parents[1] / "fixtures" / "unitalk_deploy" / "v1-job.json"
    fixture = json.loads(path.read_text(encoding="utf-8"))
    jwk = fixture["public_jwk"]
    keys = {jwk["kid"]: base64.urlsafe_b64decode(jwk["x"] + "=")}
    target = Target(**fixture["payload"]["target"])
    job = verify_job(fixture["job_jws"], keys, target, now=fixture["now"])
    assert job.job_id == fixture["payload"]["job_id"]
    assert job.package.artifact_sha256 == fixture["result"]["artifact_sha256"]
    with pytest.raises(InvalidJob, match="signature"):
        verify_job(fixture["bad_signature_jws"], keys, target, now=fixture["now"])


def test_rejects_wrong_signature_and_target(signed_job):
    _, sign, keys = signed_job
    other = Ed25519PrivateKey.generate().public_key().public_bytes(
        serialization.Encoding.Raw, serialization.PublicFormat.Raw
    )
    with pytest.raises(InvalidJob, match="signature"):
        verify_job(sign(), {"fixture": other}, Target("instance", "agent"), now=150)
    with pytest.raises(InvalidJob, match="target"):
        verify_job(sign(), keys, Target("other", "agent"), now=150)
    with pytest.raises(InvalidJob, match="signing key"):
        verify_job(sign(), {}, Target("instance", "agent"), now=150)


@pytest.mark.parametrize("field,value", [
    ("v", True), ("v", 2), ("aud", "other"), ("exp", 150), ("iat", 151),
    ("exp", True), ("job_id", "../escape"),
])
def test_rejects_invalid_signed_claims(signed_job, field, value):
    payload, sign, keys = signed_job
    payload[field] = value
    with pytest.raises(InvalidJob):
        verify_job(sign(), keys, Target("instance", "agent"), now=150)


def test_rejects_unsupported_header_and_digest(signed_job):
    payload, sign, keys = signed_job
    with pytest.raises(InvalidJob):
        verify_job(sign(header={"alg": "EdDSA", "kid": "fixture", "jku": "https://example.invalid"}),
                   keys, Target("instance", "agent"), now=150)
    payload["package"]["artifact_sha256"] = "A" * 64
    with pytest.raises(InvalidJob):
        verify_job(sign(), keys, Target("instance", "agent"), now=150)


def test_rejects_duplicate_signed_claims(signed_job):
    payload, _, keys = signed_job
    key = Ed25519PrivateKey.from_private_bytes(bytes(range(32)))
    header = _segment(b'{"alg":"EdDSA","kid":"fixture"}')
    claims = json.dumps(payload, separators=(",", ":")).encode()
    claims = claims[:-1] + b',"aud":"unitalk-hermes-deployment-worker"}'
    encoded = header + "." + _segment(claims)
    compact = encoded + "." + _segment(key.sign(encoded.encode("ascii")))
    with pytest.raises(InvalidJob):
        verify_job(compact, keys, Target("instance", "agent"), now=150)
