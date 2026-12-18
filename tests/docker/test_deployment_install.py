"""Apply staged deployments through the real Hermes distribution and Skills Hub paths."""

import base64
import hashlib
import io
import json
import os
import sqlite3
import tarfile
from dataclasses import asdict
from functools import partial
from pathlib import Path
from types import SimpleNamespace

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from agent.secret_scope import build_profile_secret_scope
from docker.deployment_configuration import KEY_FILENAME, load_configuration_key
from docker.deployment_install import A1, Installer
from hermes_cli.config_backend import read_config_doc
from plugins.unitalk_deploy.protocol import Job, Package, Target
from plugins.unitalk_deploy.worker import RejectedRelease, Worker

pytestmark = pytest.mark.platforms("linux")


@pytest.fixture
def deployment(tmp_path, monkeypatch):
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    state = home / "deployments"
    state.mkdir()
    return home, Installer(state, tmp_path)


def _release(kind, name, profile, files, *, version="1.0.0", settings=None, unsafe=None):
    manifest = {
        "v": 1, "kind": kind, "package_id": name, "version": version,
        "settings_schema": {
            "type": "object", "additionalProperties": False,
            "properties": {"enabled": {"type": "boolean"}} if kind == "skill" else {},
        },
    }
    archive = io.BytesIO()
    with tarfile.open(fileobj=archive, mode="w:gz") as tar:
        for filename, text in {**files, "managed-deployment.json": json.dumps(manifest)}.items():
            data = text.encode()
            member = tarfile.TarInfo(filename)
            member.size = len(data)
            tar.addfile(member, io.BytesIO(data))
        if unsafe is not None:
            tar.addfile(unsafe)
    artifact = archive.getvalue()
    job = Job(f"job-{kind}-{version}", "lease", Target("instance", "agent"), profile,
              Package(kind, f"{name}@{version}", name, version, hashlib.sha256(artifact).hexdigest()),
              settings or {}, 0, 2**31)
    return job, artifact


def _profile_release(version, extra_files=None):
    return _release("profile", A1, A1, {
        "distribution.yaml": f"name: {A1}\nversion: '{version}'\n"
                             "env_requires: [{name: FIXTURE_PROVIDER_KEY}]\n",
        "config.yaml": "model:\n  model: release\n",
        "SOUL.md": f"Release {version}\n",
        "configurations/operations/a1-python-runtime-requirements.txt": "PyYAML==6.0.3\n",
        "scripts/equinet_snapshot_db.py": """
import json
import os
import sqlite3
import sys
from pathlib import Path

assert "UNITALK_API_KEY" not in os.environ and "LITELLM_KEY_ID" not in os.environ
home = Path(os.environ["HERMES_HOME"])
assert home == Path.cwd()
database = home / "equinet-data" / "website-snapshots.db"
if sys.argv[1] == "initialize":
    database.parent.mkdir(exist_ok=True)
    with sqlite3.connect(database) as db:
        db.execute("CREATE TABLE IF NOT EXISTS evidence (value TEXT)")
assert database.is_file()
print(json.dumps({"status": "ready"}))
""",
        **(extra_files or {}),
    }, version=version)


def test_profile_update_preserves_settings_database_and_unmanaged_skill(deployment, monkeypatch):
    home, installer = deployment
    monkeypatch.setenv("UNITALK_API_KEY", "test-only")
    monkeypatch.setenv("LITELLM_KEY_ID", "test-only")
    monkeypatch.setattr(installer, "_prepare_runtime", lambda job, *_: installer.state / job.job_id)
    marks = []
    assert installer(*_profile_release("1.0.0"), lambda: marks.append(1)) == "configuration_required"
    target = home / "profiles" / A1
    (target / "config.yaml").write_text("model:\n  model: local\n")
    (target / ".env").write_text("FIXTURE_PROVIDER_KEY=local-secret\n")
    custom = target / "skills" / "custom" / "SKILL.md"
    custom.parent.mkdir()
    custom.write_text("local skill")
    db_path = target / "equinet-data" / "website-snapshots.db"
    with sqlite3.connect(db_path) as db:
        db.execute("INSERT INTO evidence VALUES ('preserved')")

    assert installer(*_profile_release("2.0.0"), lambda: marks.append(2)) == "verified"
    assert marks == [1, 2]
    assert (target / "SOUL.md").read_text() == "Release 2.0.0\n"
    assert (target / "config.yaml").read_text() == "model:\n  model: local\n"
    assert (target / ".env").read_text() == "FIXTURE_PROVIDER_KEY=local-secret\n"
    assert custom.read_text() == "local skill"
    with sqlite3.connect(db_path) as db:
        assert db.execute("SELECT value FROM evidence").fetchall() == [("preserved",)]
    backup = installer.state / "backup-job-profile-2.0.0"
    assert (backup / "SOUL.md").read_text() == "Release 1.0.0\n"
    assert not any((backup / name).exists() for name in (".env", "config.yaml", "equinet-data"))


def test_bundled_wheels_supply_offline_pm_without_becoming_profile_files(deployment, monkeypatch):
    home, installer = deployment
    installer.wheelhouse = home / "absent-legacy-mount"
    wheel = "pyyaml-6.0.3-py3-none-any.whl"
    calls = []

    def build(requirements, *, out, wheelhouse, offline, **kwargs):
        assert offline
        assert requirements == ["PyYAML==6.0.3"]
        assert (wheelhouse / wheel).read_text() == "wheel fixture"
        calls.append(wheelhouse)
        out.mkdir()

    monkeypatch.setattr("docker.deployment_install.build_requirements_environment", build)
    job, artifact = _profile_release("1.0.0", {f"deployment-wheels/{wheel}": "wheel fixture"})
    assert installer(job, artifact, lambda: None) == "configuration_required"
    assert len(calls) == 1 and not calls[0].exists()
    assert not (home / "profiles" / A1 / "deployment-wheels").exists()


def test_profile_rejects_non_wheels_in_bundled_wheel_directory(deployment):
    _, installer = deployment
    job, artifact = _profile_release("1.0.0", {"deployment-wheels/requirements.txt": "bad"})
    with pytest.raises(RejectedRelease, match="invalid_artifact"):
        installer(job, artifact, lambda: pytest.fail("unexpected mutation"))


def test_standalone_skill_uses_quarantine_and_persists_toggle(deployment):
    home, installer = deployment
    profile = home / "profiles" / "fixture"
    profile.mkdir(parents=True)
    (profile / "config.yaml").write_text("model:\n  model: keep\n")
    job, artifact = _release("skill", "fixture-skill", "fixture", {
        "SKILL.md": "---\nname: fixture-skill\ndescription: Format a summary.\n---\n# Format a summary\n",
    }, settings={"enabled": False})
    assert installer(job, artifact, lambda: None) == "verified"
    assert (profile / "skills" / "fixture-skill" / "SKILL.md").is_file()
    assert "fixture-skill" in (profile / "config.yaml").read_text()
    assert read_config_doc(profile / "config.yaml")["model"]["default"] == "keep"
    with pytest.raises(RejectedRelease, match="unmanaged_skill_conflict"):
        installer(job, artifact, lambda: pytest.fail("unexpected mutation"))


@pytest.mark.parametrize("member", ["traversal", "symlink"])
def test_rejects_digest_and_unsafe_archive_before_writes(deployment, member):
    _, installer = deployment
    unsafe = tarfile.TarInfo("../escape" if member == "traversal" else "shortcut")
    if member == "symlink":
        unsafe.type = tarfile.SYMTYPE
        unsafe.linkname = "SKILL.md"
    job, artifact = _release("skill", "fixture-skill", "fixture", {"SKILL.md": "test"}, unsafe=unsafe)
    with pytest.raises(RejectedRelease, match="artifact_digest_mismatch"):
        installer(job, artifact + b"x", lambda: pytest.fail("unexpected mutation"))
    with pytest.raises(RejectedRelease, match="invalid_artifact"):
        installer(job, artifact, lambda: pytest.fail("unexpected mutation"))


def test_container_lock_serializes_workers(tmp_path):
    from docker.deployment_worker import _worker_lock

    with _worker_lock(tmp_path):
        with pytest.raises(BlockingIOError), _worker_lock(tmp_path):
            pytest.fail("second worker acquired the instance lock")
    with _worker_lock(tmp_path):
        assert (tmp_path / "worker.lock").is_file()


def _segment(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


class ConfigurationPlane:
    def __init__(self, installer, key, installed):
        self.installer, self.key, self.installed = installer, key, installed
        self.signer = Ed25519PrivateKey.generate()
        self.receipts = []

    def prepare(self, values, *, index=1, package=None, encrypted_to=None, plaintext=None, tamper_aad=False):
        package = asdict(self.installed.package) if package is None else package
        public = (encrypted_to or self.key).private_key.public_key()
        der = public.public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
        key_id = hashlib.sha256(der).hexdigest()
        request_id = f"00000000-0000-4000-8000-{index:012d}"
        names = sorted(values)
        target, profile = self.installed.target, self.installed.profile
        aad = json.dumps(["unitalk-profile-env-v1", target.instance_id, profile, package["release_id"],
                          key_id, request_id, names], separators=(",", ":")).encode()
        secret, nonce = AESGCM.generate_key(bit_length=256), os.urandom(12)
        wrapped = public.encrypt(secret, padding.OAEP(
            mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=b"",
        ))
        encoded = json.dumps(values).encode() if plaintext is None else plaintext
        envelope = {
            "key_id": key_id, "request_id": request_id.replace("4000-8000", "4000-9000") if tamper_aad else request_id,
            "names": names, "wrapped_key": _segment(wrapped),
            "nonce": _segment(nonce), "ciphertext": _segment(AESGCM(secret).encrypt(nonce, encoded, aad)),
        }
        payload = {
            "v": 2, "aud": "unitalk-hermes-deployment-worker", "job_id": f"config-{index}",
            "lease_id": f"lease-{index}", "profile": profile, "target": asdict(target),
            "package": package, "settings": {}, "iat": 100, "exp": 200,
            "operation": "configure_profile", "configuration": envelope,
        }
        header = _segment(b'{"alg":"EdDSA","kid":"test"}')
        message = header + "." + _segment(json.dumps(payload).encode())
        self.compact = message + "." + _segment(self.signer.sign(message.encode("ascii")))
        return envelope

    def session(self, _):
        return SimpleNamespace(target=self.installed.target, expires_at=400,
                               signing_keys={"test": self.signer.public_key().public_bytes_raw()})

    def claim(self, _):
        return self.compact

    def result(self, _, job_id, receipt):
        self.receipts.append((job_id, receipt))

    def worker(self):
        # No artifact method on the plane: configuration must never fetch one.
        return Worker(self, "fixture", self.installer.state / "journal.db", self.installer,
                      configure=partial(self.installer.configure, key=self.key), clock=lambda: 150)


@pytest.fixture
def installed_profile(deployment, monkeypatch):
    home, installer = deployment
    monkeypatch.setattr(installer, "_prepare_runtime", lambda job, *_: installer.state / job.job_id)
    names = ["FIXTURE_PROVIDER_KEY", "FIXTURE_OTHER_KEY", "FIXTURE_THIRD_KEY", "PATH"]
    declarations = "\n".join(f"  - name: {name}\n    required: {str(name != 'PATH').lower()}" for name in names)
    job, artifact = _profile_release("1.0.0", {
        "distribution.yaml": f"name: {A1}\nversion: '1.0.0'\nenv_requires:\n{declarations}\n",
    })
    assert installer(job, artifact, lambda: None) == "configuration_required"
    target = home / "profiles" / A1
    return home, target, ConfigurationPlane(installer, load_configuration_key(installer.state), job)


def test_configuration_applies_to_legacy_owner_and_is_visible_to_new_profile_scope(installed_profile, monkeypatch):
    home, target, plane = installed_profile
    owner = plane.installer.state / f"profile-{A1}.json"
    record = json.loads(owner.read_text())
    del record["artifact_sha256"]
    owner.write_text(json.dumps(record))
    unrelated = 'EXTRA="line one\nFIXTURE_PROVIDER_KEY=inside another value\nline three"\n'
    dotenv = target / ".env"
    dotenv.write_text(f"# comment\n{unrelated}export FIXTURE_PROVIDER_KEY=old\n'FIXTURE_PROVIDER_KEY'=duplicate\n")
    dotenv.chmod(0o640)
    sibling = target.parent / "other"
    sibling.mkdir()
    (sibling / ".env").write_text("FIXTURE_PROVIDER_KEY=sibling\n")
    (home / ".env").write_text("FIXTURE_PROVIDER_KEY=default\n")
    monkeypatch.setenv("FIXTURE_PROVIDER_KEY", "process-local")

    value = ' fixture # "quote" \\ literal '
    envelope = plane.prepare({"FIXTURE_PROVIDER_KEY": value, "FIXTURE_OTHER_KEY": "literal-$variable;value"})
    worker = plane.worker()
    assert worker.poll()
    assert plane.receipts[-1][1] == {
        "lease_id": "lease-1", "release_id": plane.installed.package.release_id,
        "artifact_sha256": plane.installed.package.artifact_sha256, "outcome": "applied",
        "code": "configuration_required", "missing_env": ["FIXTURE_THIRD_KEY"],
    }
    assert dotenv.read_text().startswith("# comment\n" + unrelated)
    assert dotenv.stat().st_mode & 0o777 == 0o600
    assert build_profile_secret_scope(target, process_home=False)["FIXTURE_PROVIDER_KEY"] == value
    assert build_profile_secret_scope(target, process_home=False)["FIXTURE_OTHER_KEY"] == "literal-$variable;value"
    assert build_profile_secret_scope(sibling, process_home=False)["FIXTURE_PROVIDER_KEY"] == "sibling"
    assert (home / ".env").read_text() == "FIXTURE_PROVIDER_KEY=default\n"
    assert os.environ["FIXTURE_PROVIDER_KEY"] == "process-local"
    plane.prepare({"FIXTURE_THIRD_KEY": "last-fixture"}, index=2)
    assert worker.poll()
    assert plane.receipts[-1][1]["code"] == "verified"
    assert plane.receipts[-1][1]["missing_env"] == []
    journal = (plane.installer.state / "journal.db").read_bytes()
    assert envelope["ciphertext"].encode() not in journal and b"last-fixture" not in journal


@pytest.mark.parametrize("failure,code", [
    ("other_host", "invalid_encrypted_configuration"), ("wrong_plaintext", "invalid_encrypted_configuration"),
    ("tampered_aad", "invalid_encrypted_configuration"),
    ("stale_release", "installed_release_mismatch"), ("wrong_digest", "installed_release_mismatch"),
    ("undeclared", "undeclared_env"), ("unsafe", "env_write_refused"), ("managed", "env_write_refused"),
    ("normalized", "unsupported_env_value"), ("template", "unsupported_env_value"),
    ("unsafe_path", "apply_unverified"),
])
def test_configuration_preflight_preserves_all_values_on_failure(installed_profile, failure, code, monkeypatch):
    home, target, plane = installed_profile
    dotenv = target / ".env"
    values = {"FIXTURE_OTHER_KEY": "valid-fixture", "FIXTURE_PROVIDER_KEY": "another-fixture"}
    values.update({
        "undeclared": {"UNDECLARED": "invalid-fixture"},
        "unsafe": {"PATH": "unsafe-fixture"},
        "normalized": {"FIXTURE_PROVIDER_KEY": "line\nbreak"},
        "template": {"FIXTURE_PROVIDER_KEY": "${HOME}"},
    }.get(failure, {}))
    kwargs = {
        "wrong_plaintext": {
            "plaintext": b'{"FIXTURE_OTHER_KEY":"abc","FIXTURE_OTHER_KEY":"def","FIXTURE_PROVIDER_KEY":"xyz"}',
        },
        "tampered_aad": {"tamper_aad": True},
    }.get(failure, {})
    package_update = {
        "stale_release": {"release_id": "other-release"},
        "wrong_digest": {"artifact_sha256": "0" * 64},
    }.get(failure)
    if package_update:
        kwargs["package"] = {**asdict(plane.installed.package), **package_update}
    if failure == "other_host":
        state = home / "another-worker"
        state.mkdir()
        kwargs["encrypted_to"] = load_configuration_key(state)
    if failure == "managed":
        admin = home / "managed"
        admin.mkdir()
        (admin / ".env").write_text("FIXTURE_PROVIDER_KEY=managed\n")
        monkeypatch.setattr("hermes_cli.managed_scope.get_managed_dir", lambda: admin)
    if failure == "unsafe_path":
        dotenv.symlink_to(home / ".env")
    dotenv.write_text("FIXTURE_OTHER_KEY=unchanged\n")
    plane.prepare(values, **kwargs)
    assert plane.worker().poll()
    receipt = plane.receipts[-1][1]
    assert (receipt["outcome"], receipt["code"]) == ("failed", code)
    assert "missing_env" not in receipt
    assert dotenv.read_text() == "FIXTURE_OTHER_KEY=unchanged\n"


def test_configuration_interruption_after_replace_fences_replay(installed_profile, monkeypatch):
    _, target, plane = installed_profile
    plane.prepare({"FIXTURE_PROVIDER_KEY": "first-fixture"})
    replace = os.replace

    def interrupt_after_replace(source, destination, **kwargs):
        replace(source, destination, **kwargs)
        if destination == ".env":
            raise KeyboardInterrupt

    with monkeypatch.context() as patch:
        patch.setattr(os, "replace", interrupt_after_replace)
        worker = plane.worker()
        with pytest.raises(KeyboardInterrupt):
            worker.poll()
        worker.db.close()
    dotenv = target / ".env"
    assert dotenv.read_text() == "FIXTURE_PROVIDER_KEY=first-fixture\n"
    dotenv.write_text("FIXTURE_PROVIDER_KEY=later-local-change\n")
    assert plane.worker().poll()
    assert plane.receipts[-1][1]["outcome"] == "needs_reconciliation"
    assert "missing_env" not in plane.receipts[-1][1]
    assert dotenv.read_text() == "FIXTURE_PROVIDER_KEY=later-local-change\n"


def test_persistent_configuration_key_fails_closed(tmp_path):
    key = load_configuration_key(tmp_path)
    path = tmp_path / KEY_FILENAME
    orphan = tmp_path / (".deployment-" + "a" * 32 + ".tmp")
    orphan.write_text("unpublished-fake-content")
    unrelated = tmp_path / "unrelated.tmp"
    unrelated.touch()
    assert path.stat().st_mode & 0o777 == 0o600
    assert load_configuration_key(tmp_path).header() == key.header()
    assert not orphan.exists() and unrelated.exists()
    path.chmod(0o644)
    with pytest.raises(ValueError, match="invalid worker configuration key"):
        load_configuration_key(tmp_path)
    path.chmod(0o600)
    path.write_bytes(b"not a private key")
    with pytest.raises(ValueError, match="invalid worker configuration key"):
        load_configuration_key(tmp_path)
    assert path.read_bytes() == b"not a private key"
    path.rename(tmp_path / "other")
    path.symlink_to(tmp_path / "missing")
    with pytest.raises(ValueError, match="invalid worker configuration key"):
        load_configuration_key(tmp_path)
    assert path.is_symlink()
