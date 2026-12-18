"""Container adapters for verified profiles and standalone skills."""

import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
from pathlib import Path

from agent.runtime_scope import bind_state, scope_for_profile
from docker.deployment_artifact import DEPLOYMENT_WHEELS, MAX_EXPANDED, _check_manifest, stage_release
from docker.deployment_configuration import update_environment
from hermes_cli.config import load_config
from hermes_cli.config_backend import ConfigBackendUnavailable, read_config_doc
from hermes_cli.env_loader import resolve_home_dotenv
from hermes_cli.profile_distribution import (
    DistributionError,
    MANIFEST_FILENAME,
    _merges_per_root,
    install_distribution,
    plan_install,
    read_manifest,
    update_distribution_from_staged,
)
from hermes_cli.profiles import get_profile_dir, profile_exists, profile_path_is_private, validate_profile_name
from hermes_cli.skills_config import get_disabled_skills, save_disabled_skills
from hermes_yaml import YAMLError
from plugins.unitalk_deploy.protocol import InvalidJob
from plugins.unitalk_deploy.worker import RejectedRelease
from pm import InstallError, build_requirements_environment
from tools.skill_manager_tool import _find_skill, _read_frontmatter_name, _skill_mutation_lock
from tools.skills_guard import scan_skill
from tools.skills_hub import HubLockFile
from tools.skills_hub_install import discard_quarantine, hub_install_lock, install_from_quarantine, quarantine_bundle
from tools.skills_hub_models import SkillBundle
from utils.files import atomic_json_write

REQUIREMENTS = {
    "equinet-a1-icp-discovery": "a1",
    "equinet-a2-enrichment": "a2",
    "equinet-a3-outreach-drafter": "a3",
}
PROFILE_METADATA = {"distribution.yaml", "config.yaml"}
A1 = "equinet-a1-icp-discovery"


def _profile_payload(job, staged, target, previous):
    plan = plan_install(str(staged), staged.parent, override_name=job.profile)
    manifest = read_manifest(staged)
    roots = {entry.name for entry in staged.iterdir()}
    if (manifest is None or manifest.name != job.profile or manifest.version != job.package.version
            or plan.has_cron or set(manifest.distribution_owned or roots) != roots):
        raise RejectedRelease("invalid_distribution")
    paths = {
        entry.relative_to(staged).as_posix(): entry.is_dir()
        for entry in staged.rglob("*")
    }
    for name, directory in paths.items():
        live = target / name
        if profile_path_is_private(tuple(name.split("/"))) or live.is_symlink():
            raise RejectedRelease("profile_path_conflict")
        if not live.exists():
            continue
        if live.is_dir() != directory or (not directory and name not in previous):
            raise RejectedRelease("profile_path_conflict")
        # The installer swaps authored roots wholesale, including retired files.
        if directory and not _merges_per_root(staged / name, tuple(name.split("/"))):
            if any(entry.relative_to(target).as_posix() not in previous for entry in live.rglob("*")):
                raise RejectedRelease("unmanaged_file_conflict")
    return paths


def _backup_managed_files(target, previous, destination):
    """Snapshot prior authored files only, never the local runtime, config or SQLite."""
    destination.mkdir(mode=0o700)
    total = 0
    for name, directory in previous["paths"].items():
        if directory or name == "config.yaml":
            continue
        source = target / name
        if source.resolve() != source or profile_path_is_private(tuple(name.split("/"))):
            raise RejectedRelease("rollback_path_conflict")
        if not source.exists():
            continue
        info = source.stat()
        total += info.st_size
        if not stat.S_ISREG(info.st_mode) or total > MAX_EXPANDED:
            raise RejectedRelease("rollback_size_or_type")
        backup = destination / name
        backup.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, backup)


def _verify_config(target):
    if not isinstance(read_config_doc(target / "config.yaml"), (dict, type(None))):
        raise RejectedRelease("invalid_profile_config")


class Installer:
    def __init__(self, state: Path, wheelhouse: Path):
        self.state = state
        self.wheelhouse = wheelhouse

    def _target(self, job):
        try:
            validate_profile_name(job.profile)
        except ValueError as exc:
            raise RejectedRelease("invalid_profile") from exc
        if job.profile == "default" or not re.fullmatch(r"[a-z0-9_-]+", job.profile):
            raise RejectedRelease("invalid_profile")
        target = get_profile_dir(job.profile)
        if target.is_symlink() or target.parent.is_symlink():
            raise RejectedRelease("profile_path_conflict")
        return target

    def __call__(self, job, artifact, mark_started):
        target = self._target(job)
        with tempfile.TemporaryDirectory(prefix="stage-", dir=self.state) as temp:
            staged = stage_release(job, artifact, Path(temp))
            # Artifact application uses profile paths/config only; never hydrate provider
            # credentials or the profile's terminal policy in this process.
            with bind_state(scope_for_profile(target), secrets={}, terminal=False):
                try:
                    apply = self._profile if job.package.kind == "profile" else self._skill
                    return apply(job, staged, target, mark_started)
                except (DistributionError, ConfigBackendUnavailable, YAMLError) as exc:
                    raise RuntimeError("installer could not verify deployment") from exc

    def configure(self, job, mark_started, *, key):
        target = self._target(job)
        if job.profile != job.package.package_id or not profile_exists(job.profile):
            raise RejectedRelease("unmanaged_profile")
        try:
            values = key.open(job)
        except InvalidJob:
            raise RejectedRelease("invalid_encrypted_configuration") from None

        def installed_manifest():
            owner = self.state / f"profile-{job.profile}.json"
            try:
                for path in (owner, target / MANIFEST_FILENAME, target / "managed-deployment.json"):
                    info = path.lstat()
                    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                        raise ValueError("invalid deployment metadata")
                record = json.loads(owner.read_text(encoding="utf-8"))
                manifest = read_manifest(target)
                _check_manifest(job, target)
            except (OSError, ValueError, DistributionError, YAMLError, RecursionError):
                raise RejectedRelease("unmanaged_profile") from None
            if not isinstance(record, dict) or record.get("phase") != "verified":
                raise RejectedRelease("profile_reconciliation_required")
            # Legacy verified owners have a release ID but did not persist the artifact digest.
            if (record.get("release_id") != job.package.release_id
                    or record.get("artifact_sha256", job.package.artifact_sha256) != job.package.artifact_sha256
                    or manifest is None or manifest.name != job.profile or manifest.version != job.package.version):
                raise RejectedRelease("installed_release_mismatch")
            if not values.keys() <= {item.name for item in manifest.env_requires}:
                raise RejectedRelease("undeclared_env")
            return manifest

        with bind_state(scope_for_profile(target), secrets={}, terminal=False):
            return update_environment(self.state, target, values, installed_manifest, mark_started)

    def _profile(self, job, staged, target, mark_started):
        if job.profile != job.package.package_id or job.profile not in REQUIREMENTS:
            raise RejectedRelease("unsupported_profile_package")
        bundled_wheels = staged / DEPLOYMENT_WHEELS
        wheelhouse = self.wheelhouse
        if bundled_wheels.is_dir():
            # Dependency artifacts are not part of the owned profile payload.
            wheelhouse = staged.parent / DEPLOYMENT_WHEELS
            bundled_wheels.rename(wheelhouse)
        owner = self.state / f"profile-{job.profile}.json"
        previous = json.loads(owner.read_text(encoding="utf-8")) if owner.exists() else None
        if previous is not None and previous["phase"] != "verified":
            raise RejectedRelease("profile_reconciliation_required")
        if target.exists() and (not previous or not profile_exists(job.profile)):
            raise RejectedRelease("unmanaged_profile")
        try:
            paths = _profile_payload(job, staged, target, previous["paths"] if previous else {})
            requirements = self._requirements(staged, job.profile, wheelhouse)
            if target.exists():
                _verify_config(target)
            _verify_config(staged)
        except (DistributionError, ConfigBackendUnavailable, YAMLError) as exc:
            raise RejectedRelease("profile_preflight_failed") from exc
        virtualenv = target / ".venv"
        if os.path.lexists(virtualenv) and (
            not virtualenv.is_symlink() or not previous or str(virtualenv.resolve()) != previous.get("runtime")
        ):
            raise RejectedRelease("unmanaged_dependencies")
        if job.profile != A1:
            try:
                producer = get_profile_dir(A1)
                live_script = producer / "scripts" / "equinet_snapshot_db.py"
                signed_script = staged / "scripts" / "equinet_snapshot_db.py"
                # Equinet ships the same store module in all three profiles. Verify
                # the prerequisite's executable against the just-verified artifact.
                if live_script.resolve() != live_script or live_script.read_bytes() != signed_script.read_bytes():
                    raise RuntimeError("prerequisite storage adapter differs")
                _storage_command(producer, "check")
            except (OSError, RuntimeError, ValueError) as exc:
                raise RejectedRelease("prerequisite_not_ready") from exc
        runtime = self._prepare_runtime(job, requirements, wheelhouse)
        backup = self.state / f"backup-{job.job_id}"
        if previous:
            _backup_managed_files(target, previous, backup)
        mark_started()
        atomic_json_write(owner, {"phase": "applying", "previous": previous, "backup": backup.name,
                                  "new_paths": paths}, fsync_dir=True)
        if target.exists():
            update_distribution_from_staged(job.profile, staged)
        else:
            install_distribution(str(staged), name=job.profile)
        link = staged.parent / "runtime-link"
        link.symlink_to(runtime, target_is_directory=True)
        os.replace(link, virtualenv)
        self._check_profile(job, staged, target, paths)
        manifest = read_manifest(target)
        values = resolve_home_dotenv(target, lookup_env={})
        code = "configuration_required" if any(
            item.required and not (values.get(item.name) or "").strip() for item in manifest.env_requires
        ) else "verified"
        atomic_json_write(owner, {"phase": "verified", "paths": paths, "release_id": job.package.release_id,
                                  "artifact_sha256": job.package.artifact_sha256,
                                  "runtime": str(runtime), "backup": backup.name if previous else None}, fsync_dir=True)
        return code

    def _requirements(self, staged, profile, wheelhouse):
        role = REQUIREMENTS[profile]
        path = staged / "configurations" / "operations" / f"{role}-python-runtime-requirements.txt"
        readiness = staged / "scripts" / "equinet_snapshot_db.py"
        if not readiness.is_file() or not path.is_file() or not wheelhouse.is_dir():
            raise RejectedRelease("missing_runtime_inputs")
        if path.stat().st_size > 8192:
            raise RejectedRelease("unsupported_dependency")
        requirements = path.read_text(encoding="utf-8").splitlines()
        if not requirements or any(not re.fullmatch(r"[A-Za-z0-9_-]+==[0-9]+(?:\.[0-9]+)+", line)
                                   for line in requirements):
            raise RejectedRelease("unsupported_dependency")
        return requirements

    def _prepare_runtime(self, job, requirements, wheelhouse):
        output = self.state / f"runtime-{job.job_id}"
        try:
            build_requirements_environment(requirements, out=output, python=Path(sys.executable),
                                           cache=self.state / "wheel-cache", env=_child_env(self.state),
                                            wheelhouse=wheelhouse, offline=True, explicit=True)
        except (OSError, InstallError, ValueError) as exc:
            raise RejectedRelease("dependency_install_failed") from exc
        return output

    def _check_profile(self, job, staged, target, paths):
        manifest = read_manifest(target)
        if manifest is None or manifest.name != job.profile or manifest.version != job.package.version:
            raise RuntimeError("profile manifest verification failed")
        try:
            _verify_config(target)
        except RejectedRelease as exc:
            raise RuntimeError("installed config verification failed") from exc
        for name, directory in paths.items():
            if not directory and name not in PROFILE_METADATA and (staged / name).read_bytes() != (target / name).read_bytes():
                raise RuntimeError("installed file verification failed")
        for phase in ("initialize", "check"):
            _storage_command(target, phase)

    def _skill(self, job, staged, target, mark_started):
        name = job.package.package_id
        if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,63}", name) or not (staged / "SKILL.md").is_file():
            raise RejectedRelease("invalid_skill")
        if _read_frontmatter_name(staged / "SKILL.md") != name:
            raise RejectedRelease("invalid_skill_identity")
        if not profile_exists(job.profile) or (target / "skills").is_symlink():
            raise RejectedRelease("missing_skill_target")
        files = {
            file.relative_to(staged).as_posix(): file.read_bytes()
            for file in staged.rglob("*") if file.is_file() and file.name != "managed-deployment.json"
        }
        bundle = SkillBundle(name, files, "unitalk-intranet", name, "community")
        # Check the same namespace and locks as local install and skill editing.
        with hub_install_lock(), _skill_mutation_lock(name):
            if (_find_skill(name) or HubLockFile().get_installed(name)
                    or os.path.lexists(target / "skills" / name)):
                raise RejectedRelease("unmanaged_skill_conflict")
            quarantine = quarantine_bundle(bundle)
            try:
                scan = scan_skill(quarantine, source=bundle.source, trust_level=bundle.trust_level)
                if scan.verdict != "safe":
                    raise RejectedRelease("skill_scan_rejected")
                mark_started()
                installed = install_from_quarantine(quarantine, name, "", bundle, scan)
                if "enabled" in job.settings:
                    config = load_config()
                    disabled = get_disabled_skills(config)
                    (disabled.discard if job.settings["enabled"] else disabled.add)(name)
                    save_disabled_skills(config, disabled)
                    if (name not in get_disabled_skills(load_config())) != job.settings["enabled"]:
                        raise RuntimeError("skill setting did not persist")
                if not (installed / "SKILL.md").is_file():
                    raise RuntimeError("skill missing after install")
            finally:
                discard_quarantine(quarantine)
        return "verified"


def _child_env(target):
    return {"HOME": str(Path.home()), "HERMES_HOME": str(target),
            "PATH": os.defpath, "LANG": "C.UTF-8"}


def _storage_command(target, phase):
    script = target / "scripts" / "equinet_snapshot_db.py"
    if script.resolve() != script or not script.is_file():
        raise RuntimeError("storage adapter missing")
    try:
        result = subprocess.run([sys.executable, "-I", str(script), phase], cwd=target,
                                env=_child_env(target), stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, timeout=30, check=True)
    except subprocess.SubprocessError as exc:
        raise RuntimeError("storage readiness failed") from exc
    if json.loads(result.stdout).get("status") != "ready":
        raise RuntimeError("storage readiness failed")
