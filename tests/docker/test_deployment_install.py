"""Apply staged deployments through the real Hermes distribution and Skills Hub paths."""

import hashlib
import io
import json
import sqlite3
import tarfile
from pathlib import Path

import pytest

from docker.deployment_install import A1, Installer
from hermes_cli.config_backend import read_config_doc
from plugins.unitalk_deploy.protocol import Job, Package, Target
from plugins.unitalk_deploy.worker import RejectedRelease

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
