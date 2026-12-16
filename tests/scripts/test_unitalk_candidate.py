"""Only reviewed marker-only proposals can select a verified main commit."""
from pathlib import Path

import pytest

from scripts.releases import unitalk_candidate as release


@pytest.mark.parametrize(("decisions", "permission", "accepted"), [
    ([("APPROVED", "old")], "admin", False),
    ([("APPROVED", "head"), ("CHANGES_REQUESTED", "head")], "write", False),
    ([("APPROVED", "head")], "read", False),
    ([("APPROVED", "head"), ("COMMENTED", "head")], "write", True),
])
def test_requires_current_maintainer_approval(monkeypatch, decisions, permission, accepted):
    def api(repo, path, *args):
        if path == "pulls/17/reviews":
            return [[{"user": {"login": "reviewer"}, "state": state, "commit_id": commit}
                     for state, commit in decisions]]
        assert path == "collaborators/reviewer/permission"
        return {"permission": permission}

    monkeypatch.setattr(release, "api", api)
    if accepted:
        release.require_approval("org/repo", 17, "head")
    else:
        with pytest.raises(ValueError, match="maintainer"):
            release.require_approval("org/repo", 17, "head")


def test_marker_selects_exact_candidate_even_if_main_advanced(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    git = release.git
    git("init", "-b", "main")
    git("config", "user.name", "Test")
    git("config", "user.email", "test@example.com")
    git("commit", "--allow-empty", "-m", "last included change")
    candidate = git("rev-parse", "HEAD")
    git("switch", "-c", "proposal")
    marker = Path(release.MARKER)
    marker.parent.mkdir()
    marker.write_text(candidate + "\n")
    git("add", ".")
    git("commit", "-m", "propose")
    head = git("rev-parse", "HEAD")
    git("switch", "main")
    git("commit", "--allow-empty", "-m", "next batch")
    git("merge", "--no-ff", "proposal", "-m", "approve batch")
    assert release.verify_marker("HEAD", head) == candidate

    git("switch", "proposal")
    Path("extra").touch()
    git("add", "extra")
    git("commit", "--amend", "--no-edit")
    with pytest.raises(ValueError, match="only the candidate marker"):
        release.verify_marker("main", git("rev-parse", "HEAD"))


@pytest.mark.parametrize(("runs", "jobs", "accepted"), [
    ([], [], False),
    ([{"head_sha": "other", "conclusion": "success"}], [], False),
    ([{"head_sha": "candidate", "conclusion": None}], [], False),
    ([{"head_sha": "candidate", "conclusion": "success", "id": 1}], [], False),
    ([{"head_sha": "candidate", "conclusion": "success", "id": 1}],
     [{"name": release.CI_GATE, "conclusion": "skipped"}], False),
    ([{"head_sha": "candidate", "conclusion": "success", "id": 1}],
     [{"name": release.CI_GATE, "conclusion": "success"}], True),
])
def test_ci_requires_green_aggregate_for_candidate(monkeypatch, runs, jobs, accepted):
    def api(repo, path, *args):
        if path.startswith("actions/workflows/ci.yaml/runs?"):
            assert "head_sha=candidate" in path and "event=push" in path
            return {"workflow_runs": runs}
        assert path.startswith("actions/runs/1/jobs?")
        return [{"jobs": jobs}]

    monkeypatch.setattr(release, "api", api)
    if accepted:
        release.verify_ci("org/repo", "candidate")
    else:
        with pytest.raises(ValueError):
            release.verify_ci("org/repo", "candidate")
