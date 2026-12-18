"""Persistent host key and atomic profile-local configuration writes."""

import io
import os
import re
import secrets
import stat
from contextlib import contextmanager, suppress

from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from dotenv.parser import parse_stream

from agent.secret_scope import _is_global_env
from hermes_cli.config import _env_write_lock, _quote_env_value, require_env_writable, validate_env_var_name_for_write
from hermes_cli.config_credential_values import _is_ascii_credential_env_name, normalize_env_value_for_write
from hermes_cli.env_loader import resolve_home_dotenv
from plugins.unitalk_deploy.configuration import ConfigurationKey
from plugins.unitalk_deploy.worker import RejectedRelease

KEY_FILENAME = "configuration-key.der"
_STAGING_NAME = re.compile(r"\.deployment-[a-f0-9]{32}\.tmp")


@contextmanager
def _directory(path, *, dir_fd=None):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=dir_fd)
    try:
        yield fd
    finally:
        os.close(fd)


def _open_regular(directory, name, *, private=False):
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    try:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_uid != os.geteuid()
                or (private and stat.S_IMODE(info.st_mode) != 0o600)):
            raise ValueError("unsafe deployment file")
        return os.fdopen(fd, "rb")
    except BaseException:
        os.close(fd)
        raise


def _atomic_write(staging, destination, name, data, *, mark_started=None):
    # A dirfd and strict rename matter here: the general Hermes writer follows
    # destination symlinks and can fall back to an in-place write on a bind mount.
    temporary = f".deployment-{secrets.token_hex(16)}.tmp"
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=staging)
    try:
        with os.fdopen(fd, "wb") as stream:
            os.fchmod(stream.fileno(), 0o600)
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        if mark_started is not None:
            mark_started()
        os.replace(temporary, name, src_dir_fd=staging, dst_dir_fd=destination)
        os.fsync(destination)
        if staging != destination:
            os.fsync(staging)
    finally:
        with suppress(FileNotFoundError):
            os.unlink(temporary, dir_fd=staging)


def load_configuration_key(state):
    """Called under the worker lock; an invalid existing key is never replaced."""
    try:
        with _directory(state) as directory:
            # A hard kill may leave a staged write. It was never published and
            # can be removed safely while no other worker holds this state.
            for name in os.listdir(directory):
                if _STAGING_NAME.fullmatch(name):
                    os.unlink(name, dir_fd=directory)
            try:
                stream = _open_regular(directory, KEY_FILENAME, private=True)
            except FileNotFoundError:
                key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
                _atomic_write(directory, directory, KEY_FILENAME, key.private_bytes(
                    serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption(),
                ))
            else:
                with stream:
                    encoded = stream.read(4097)
                if len(encoded) > 4096:
                    raise ValueError("invalid configuration key size")
                key = serialization.load_der_private_key(encoded, password=None)
            if not isinstance(key, rsa.RSAPrivateKey) or key.key_size != 2048 or key.public_key().public_numbers().e != 65537:
                raise ValueError("invalid configuration key parameters")
    except (OSError, TypeError, ValueError, UnsupportedAlgorithm):
        raise ValueError("invalid worker configuration key") from None
    return ConfigurationKey(key)


def _env_assignment(name, value):
    try:
        require_env_writable(name, "set")
        validate_env_var_name_for_write(name)
    except ValueError:
        raise RejectedRelease("env_write_refused") from None
    if _is_global_env(name) or name in {"UNITALK_API_KEY", "LITELLM_KEY_ID"}:
        raise RejectedRelease("env_write_refused")
    try:
        # The writer's credential normalization warns with individual offending
        # characters. Refuse those before calling it, and refuse any normalization.
        if (_is_ascii_credential_env_name(name) and not value.isascii()
                or "${" in value or value.lstrip().startswith("op://")
                or normalize_env_value_for_write(name, value) != value):
            raise ValueError("not a literal env value")
        quoted = _quote_env_value(value)
        # Keep the assignment safe even if a local shell sources the dotenv.
        if any(char in value for char in "$`!\\;&|<>()~"):
            if "'" in value or "\\" in value:
                # Double quoting handles backslashes unless shell expansion is also present.
                if any(char in value for char in "$`!"):
                    raise ValueError("not a shell-safe env value")
                if not quoted.startswith('"'):
                    quoted = '"' + value.replace("\\", "\\\\") + '"'
            else:
                quoted = f"'{value}'"
        return f"{name}={quoted}\n"
    except ValueError:
        raise RejectedRelease("unsupported_env_value") from None


def _merge_environment(text, values):
    bom = "\ufeff" if text.startswith("\ufeff") else ""
    pending = {name: _env_assignment(name, value) for name, value in values.items()}
    original = list(parse_stream(io.StringIO(text[len(bom):])))
    output = [bom]
    for binding in original:
        line = binding.original.string
        if binding.key in values and not binding.error:
            lead = line[:len(line) - len(line.lstrip())]
            output.append(lead[:lead.rfind("\n") + 1])
            output.append(pending.pop(binding.key, ""))
        else:
            output.append(line)
    merged = "".join(output)
    if pending:
        if merged != bom and not merged.endswith("\n"):
            merged += "\n"
        merged += "".join(pending.values())
    bindings = list(parse_stream(io.StringIO(merged[len(bom):])))
    actual = [(b.key, b.value) for b in bindings if b.key in values]
    if len(actual) != len(values) or dict(actual) != values:
        raise RejectedRelease("unsupported_env_value")
    if ([(b.key, b.value) for b in bindings if b.key is not None and b.key not in values]
            != [(b.key, b.value) for b in original if b.key is not None and b.key not in values]):
        raise RejectedRelease("invalid_profile_env")
    try:
        return merged.encode("utf-8")
    except UnicodeEncodeError:
        raise RejectedRelease("unsupported_env_value") from None


def _read_environment(directory):
    try:
        stream = _open_regular(directory, ".env")
    except FileNotFoundError:
        return ""
    with stream:
        try:
            return stream.read().decode("utf-8")
        except UnicodeDecodeError:
            raise RejectedRelease("invalid_profile_env") from None


def update_environment(state, target, values, installed_manifest, mark_started):
    path = target / ".env"
    with (_directory(state) as staging, _directory(target.parent) as parent,
          _directory(target.name, dir_fd=parent) as directory):
        if os.fstat(staging).st_dev != os.fstat(directory).st_dev:
            raise RejectedRelease("profile_path_conflict")
        for fd in (parent, directory):
            info = os.fstat(fd)
            if info.st_uid != os.geteuid() or info.st_mode & (stat.S_IWGRP | stat.S_IWOTH):
                raise RejectedRelease("profile_path_conflict")
        lock_path = target / ".env.lock"
        # Hermes stamps a PID into its lock file, so it too must be a local regular file.
        with suppress(FileNotFoundError), _open_regular(directory, lock_path.name):
            pass
        with _env_write_lock(path):
            manifest = installed_manifest()
            content = _merge_environment(_read_environment(directory), values)

            def before_replace():
                if (not os.path.samestat(os.fstat(directory), target.lstat())
                        or not os.path.samestat(os.fstat(parent), target.parent.lstat())):
                    raise RejectedRelease("profile_path_conflict")
                if installed_manifest() != manifest:
                    raise RejectedRelease("installed_release_mismatch")
                mark_started()

            # Keep any uncommitted plaintext in the protected worker state, off
            # the profile tree and its backups. The final rename is atomic.
            _atomic_write(staging, directory, path.name, content, mark_started=before_replace)
            if not os.path.samestat(os.fstat(directory), target.lstat()):
                raise RuntimeError("profile moved during configuration")
            effective = resolve_home_dotenv(target, lookup_env={})
            if any(effective.get(name) != value for name, value in values.items()):
                raise RuntimeError("profile environment verification failed")
            return {item.name for item in manifest.env_requires
                    if item.required and not (effective.get(item.name) or "").strip()}
