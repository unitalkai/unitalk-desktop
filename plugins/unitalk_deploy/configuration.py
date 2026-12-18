"""Open a configuration envelope encrypted to this worker's public key."""

import base64
import hashlib
import json
from dataclasses import dataclass, field

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .protocol import InvalidJob, Job, _json


@dataclass(frozen=True)
class ConfigurationKey:
    private_key: rsa.RSAPrivateKey = field(repr=False)

    def public_der(self) -> bytes:
        return self.private_key.public_key().public_bytes(
            serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo,
        )

    def header(self) -> str:
        return base64.urlsafe_b64encode(self.public_der()).rstrip(b"=").decode("ascii")

    def open(self, job: Job) -> dict[str, str]:
        envelope = job.configuration
        if envelope is None or envelope.key_id != hashlib.sha256(self.public_der()).hexdigest():
            raise InvalidJob("configuration key mismatch")
        try:
            aad = json.dumps([
                "unitalk-profile-env-v1", job.target.instance_id, job.profile, job.package.release_id,
                envelope.key_id, envelope.request_id, envelope.names,
            ], separators=(",", ":"), ensure_ascii=False).encode("utf-8")
            key = self.private_key.decrypt(
                envelope.wrapped_key,
                padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None),
            )
            if len(key) != 32:
                raise ValueError("invalid content key")
            values = _json(AESGCM(key).decrypt(envelope.nonce, envelope.ciphertext, aad))
            if set(values) != set(envelope.names) or any(
                not isinstance(value, str) or not value.strip() for value in values.values()
            ):
                raise ValueError("invalid environment values")
        except (ValueError, InvalidTag):
            raise InvalidJob("invalid encrypted configuration") from None
        return values
