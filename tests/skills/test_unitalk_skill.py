"""A fresh profile can load the Unitalk skill and its linked guides."""

import asyncio
import json
import re
from pathlib import Path

from docker.sync_profile_skills import main as sync_container_profiles
from hermes_cli.web_routers.skills import get_skill_content, get_skills
from tools.skills_sync import sync_skills
from tools.skills_sync_bundled_ops import remove_pristine_bundled_skills
from tools.skills_tool import clear_skills_cache, skill_view


def test_unitalk_guides_available_after_sync(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    (tmp_path / ".no-bundled-skills").touch()
    sync_skills(quiet=True)
    remove_pristine_bundled_skills()
    clear_skills_cache()

    entry = json.loads(skill_view("unitalk", preprocess=False))
    assert entry["success"]
    guides = re.findall(r"`(references/[\w-]+\.md)`", entry["content"])
    assert guides
    for guide in guides:
        assert json.loads(skill_view("unitalk", file_path=guide))["success"], guide


def test_container_upgrade_visible_in_default_and_existing_dashboard_profiles(tmp_path, monkeypatch):
    home = tmp_path / ".hermes"
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    monkeypatch.setenv("HERMES_HOME", str(home))
    stock = tmp_path / "bundle" / "autonomous-ai-agents"
    monkeypatch.setenv("HERMES_BUNDLED_SKILLS", str(stock.parent))
    guide = stock / "hermes-agent" / "SKILL.md"
    guide.parent.mkdir(parents=True)
    guide.write_text("---\nname: hermes-agent\ndescription: Guide.\n---\nOld manual")
    named = home / "profiles" / "existing"
    for profile in (home, named):
        profile.mkdir(parents=True, exist_ok=True)
        (profile / "config.yaml").write_text("{}\n")
        (profile / ".no-bundled-skills").touch()
    assert sync_container_profiles() == 0

    guide.write_text(guide.read_text().replace("Old manual", "Updated manual"))
    (stock / "unitalk").mkdir()
    (stock / "unitalk" / "SKILL.md").write_text("---\nname: unitalk\ndescription: Guide.\n---\nUnitalk")
    assert sync_container_profiles() == 0
    for profile_name in ("default", "existing"):
        skills = asyncio.run(get_skills(profile_name))
        assert {"unitalk", "hermes-agent"} <= {s["name"] for s in skills if s["provenance"] == "bundled"}
        assert "Updated manual" in asyncio.run(get_skill_content("hermes-agent", profile_name))["content"]
