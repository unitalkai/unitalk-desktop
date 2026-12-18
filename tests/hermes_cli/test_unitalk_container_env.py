"""Unitalk container credentials apply to each profile without inheriting arbitrary launch secrets."""

import hashlib
import os

import pytest

from agent.credential_pool import get_env_prefer_dotenv
from agent.secret_scope import build_profile_secret_scope
from hermes_cli import env_loader
from hermes_cli.config import get_env_value_prefer_dotenv, reload_env
from terminal_backends.local import served_profile_child_env


@pytest.fixture
def container(tmp_path, monkeypatch):
    key = "test-container-key"
    values = {
        "UNITALK_API_KEY": key,
        "LITELLM_KEY_ID": hashlib.sha256(key.encode()).hexdigest(),
        "OPENAI_BASE_URL": "https://container.invalid/v1",
    }
    monkeypatch.setattr(env_loader, "is_container", lambda: True)
    monkeypatch.setattr(env_loader, "_LAUNCH_ENVIRON", None)
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setenv("FIRECRAWL_API_KEY", "unrelated")
    for name, value in values.items():
        monkeypatch.setenv(name, value)
    return values


def test_container_values_win_on_load_reload_and_in_each_profiles_credentialed_child(tmp_path, container):
    profile = tmp_path / "profiles" / "custom-agent"
    profile.mkdir(parents=True)
    local = "".join(f"{name}=from-profile\n" for name in container)
    (tmp_path / ".env").write_text(local)
    (profile / ".env").write_text(local)
    env_loader.load_hermes_dotenv(hermes_home=tmp_path, load_external_secrets=False)
    reload_env()
    for name, value in container.items():
        assert os.environ[name] == get_env_prefer_dotenv(name) == get_env_value_prefer_dotenv(name) == value
    for home in (tmp_path, profile):
        scope = build_profile_secret_scope(home)
        child = served_profile_child_env(target_home=home, inherit_credentials=True)
        for name, value in container.items():
            assert scope[name] == child[name] == value
        assert (home / ".env").read_text() == local
        assert not (container.keys() & served_profile_child_env(target_home=home).keys())
    assert "FIRECRAWL_API_KEY" not in served_profile_child_env(target_home=profile, inherit_credentials=True)


def test_invalid_startup_pair_cannot_be_completed_by_a_profile(tmp_path, container, monkeypatch):
    monkeypatch.setenv("LITELLM_KEY_ID", "0" * 64)
    (tmp_path / ".env").write_text(f"LITELLM_KEY_ID={container['LITELLM_KEY_ID']}\n")
    env_loader.load_hermes_dotenv(hermes_home=tmp_path, load_external_secrets=False)
    assert env_loader.unitalk_container_env() == {}
    assert not (container.keys() & build_profile_secret_scope(tmp_path / "profiles" / "other").keys())
