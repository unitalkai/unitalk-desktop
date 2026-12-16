"""A fresh profile can load the Unitalk skill and its linked guides."""

import json
import re

from tools.skills_sync import sync_skills
from tools.skills_tool import clear_skills_cache, skill_view


def test_unitalk_guides_available_after_sync(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    sync_skills(quiet=True)
    clear_skills_cache()

    entry = json.loads(skill_view("unitalk", preprocess=False))
    assert entry["success"]
    guides = re.findall(r"`(references/[\w-]+\.md)`", entry["content"])
    assert guides
    for guide in guides:
        assert json.loads(skill_view("unitalk", file_path=guide))["success"], guide
