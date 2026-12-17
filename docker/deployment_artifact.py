"""Bound and validate a signed release before passing it to Hermes's archive tooling."""

import gzip
import hashlib
import json
import re
import shutil
import tarfile
from pathlib import PureWindowsPath

from hermes_cli.archive_safe import normalize_archive_parts, safe_extract_targz
from plugins.unitalk_deploy.client import MAX_ARTIFACT
from plugins.unitalk_deploy.worker import RejectedRelease

MAX_EXPANDED = 100 * 1024 * 1024
DEPLOYMENT_WHEELS = "deployment-wheels"
WHEEL_FILENAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.+-]*\.whl")
PROFILE_ROOTS = frozenset({
    DEPLOYMENT_WHEELS, "SOUL.md", "config.yaml", "configurations", "distribution.yaml", "evaluations",
    "foundations", "integrations", "knowledge", "managed-deployment.json",
    "plugins", "profile.yaml", "scripts", "skills",
})


def _valid_wheel_member(member: tarfile.TarInfo, parts: tuple[str, ...]) -> bool:
    if len(parts) == 1:
        return member.isdir()
    return len(parts) == 2 and member.isfile() and member.size > 0 and WHEEL_FILENAME.fullmatch(parts[1]) is not None


def _check_archive(archive, expanded, kind):
    with gzip.open(archive, "rb") as source, expanded.open("wb") as out:
        remaining = MAX_EXPANDED
        while chunk := source.read(1024 * 1024):
            remaining -= len(chunk)
            if remaining < 0:
                raise ValueError("archive size")
            out.write(chunk)
    seen = set()
    wheels = 0
    with tarfile.open(expanded, "r:") as tar:
        for member in tar:
            parts = tuple(normalize_archive_parts(member.name))
            if (len(seen) >= 5000 or len(parts) > 40 or parts in seen or member.issparse()
                    or member.type not in {tarfile.REGTYPE, tarfile.AREGTYPE, tarfile.DIRTYPE}
                    or any(PureWindowsPath(part).drive or part.startswith(".") for part in parts)
                    or (kind == "profile" and parts[0] not in PROFILE_ROOTS)):
                raise ValueError("archive member")
            if kind == "profile" and parts[0] == DEPLOYMENT_WHEELS:
                if not _valid_wheel_member(member, parts):
                    raise ValueError("invalid bundled wheel member")
                wheels += member.isfile()
            seen.add(parts)
        if kind == "profile" and (DEPLOYMENT_WHEELS,) in seen and not wheels:
            raise ValueError("empty bundled wheel directory")
        if tar.offset > expanded.stat().st_size:
            raise ValueError("short archive")


def stage_release(job, artifact, workdir):
    if len(artifact) > MAX_ARTIFACT or hashlib.sha256(artifact).hexdigest() != job.package.artifact_sha256:
        raise RejectedRelease("artifact_digest_mismatch")
    if shutil.disk_usage(workdir).free < 3 * MAX_EXPANDED:
        raise RejectedRelease("insufficient_storage")
    archive, expanded, staged = (workdir / name for name in ("release.gz", "release.tar", "payload"))
    try:
        archive.write_bytes(artifact)
        _check_archive(archive, expanded, job.package.kind)
        expanded.unlink()
        staged.mkdir()
        safe_extract_targz(archive, staged)
        _check_manifest(job, staged)
    except (ValueError, OSError, EOFError, tarfile.TarError, RecursionError) as exc:
        raise RejectedRelease("invalid_artifact") from exc
    return staged


def _check_manifest(job, staged):
    package = job.package
    manifest = staged / "managed-deployment.json"
    with manifest.open("rb") as handle:
        data = handle.read(16385)
    if len(data) > 16384:
        raise ValueError("manifest too large")
    properties = {"enabled": {"type": "boolean"}} if package.kind == "skill" else {}
    identity = {
        "v": 1, "kind": package.kind, "package_id": package.package_id, "version": package.version,
    }
    parsed = json.loads(data)
    if (not isinstance(parsed, dict) or type(parsed.get("v")) is not int
            or any(parsed.get(key) != value for key, value in identity.items())):
        raise ValueError("release identity")
    schema = parsed.get("settings_schema")
    if schema != {"type": "object", "properties": {}, "additionalProperties": False} and schema != {
        "type": "object", "properties": properties, "additionalProperties": False,
    }:
        raise ValueError("unsupported settings schema")
    for name, value in job.settings.items():
        if name not in schema["properties"] or type(value) is not bool:
            raise ValueError("unsupported setting")
