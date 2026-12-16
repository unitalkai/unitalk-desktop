"""Unitalk release descriptions track the commits between published releases."""
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from scripts.releases.unitalk_release_notes import Git, Release, publish


class FakeGitHub:
    def __init__(self, releases=()):
        self.data = {release.tag: release for release in releases}
        self.writes = []
        self.fail_next_edit = False

    def releases(self):
        return list(self.data.values())

    def write(self, release, *, create):
        assert create == (release.tag not in self.data)
        if not create and self.fail_next_edit:
            self.fail_next_edit = False
            raise RuntimeError("release edit failed")
        self.data[release.tag] = release
        self.writes.append((release.tag, create))


@pytest.fixture
def repo(tmp_path):
    def git(*args):
        return subprocess.run(
            ["git", *args], cwd=tmp_path, check=True, capture_output=True, text=True,
        ).stdout.strip()

    git("init", "-b", "main")
    git("config", "user.name", "Unitalk test")
    git("config", "user.email", "test@example.com")
    return git


def commit(git, subject, tag=None):
    git("commit", "--allow-empty", "-m", subject)
    sha = git("rev-parse", "HEAD")
    if tag:
        git("tag", "-a", tag, "-m", tag)
    return sha


def release(github, repo, tag, sha):
    publish(github, Git(repo), "https://github.com/example/unitalk", tag, sha,
            f"registry/image:{tag}", f"digest-{tag}")


def test_release_lists_every_commit_since_previous_release(repo, tmp_path):
    previous = commit(repo, "previous release", "v2.0.0")
    one = commit(repo, "first change")
    repo("checkout", "-b", "feature")
    side = commit(repo, "feature change")
    repo("checkout", "main")
    repo("merge", "--no-ff", "feature", "-m", "merge feature")
    merge = repo("rev-parse", "HEAD")
    current = commit(repo, "final [change]", "v2.0.3")
    github = FakeGitHub([
        Release("v2.0.0", "old release"),
        Release("v2.0.1", "draft", draft=True),
        Release("v0.21.5", "unrelated release"),
    ])

    release(github, tmp_path, "v2.0.3", current)
    body = github.data["v2.0.3"].body
    assert "Changes since [v2.0.0]" in body
    assert previous not in body
    for sha in (one, side, merge, current):
        assert f"https://github.com/example/unitalk/commit/{sha}" in body
    assert "final \\[change\\]" in body
    assert "registry/image:v2.0.3" in body
    assert "digest-v2.0.3" in body
    assert "Windows installer" not in body


def test_first_release_and_late_previous_release_preserve_installer_links(repo, tmp_path):
    first = commit(repo, "first", "v2.0.0")
    middle = commit(repo, "middle", "v2.0.1")
    last = commit(repo, "last", "v2.0.2")
    github = FakeGitHub()

    release(github, tmp_path, "v2.0.2", last)
    assert "No previous Unitalk release." in github.data["v2.0.2"].body
    assert first not in github.data["v2.0.2"].body
    assert last in github.data["v2.0.2"].body
    release_with_link = github.data["v2.0.2"]
    github.data["v2.0.2"] = Release(
        release_with_link.tag, release_with_link.body + "\n[Windows installer](https://example.com/installer)\n",
    )

    release(github, tmp_path, "v2.0.0", first)
    assert f"/commit/{middle}" in github.data["v2.0.2"].body
    assert f"/commit/{last}" in github.data["v2.0.2"].body
    github.fail_next_edit = True
    with pytest.raises(RuntimeError, match="release edit failed"):
        release(github, tmp_path, "v2.0.1", middle)
    assert "v2.0.1" in github.data
    release(github, tmp_path, "v2.0.1", middle)
    body = github.data["v2.0.2"].body
    assert "Changes since [v2.0.1]" in body
    assert f"/commit/{middle}" not in body
    assert f"/commit/{last}" in body
    assert "[Windows installer](https://example.com/installer)" in body
    assert "digest-v2.0.2" in body

    github.writes.clear()
    release(github, tmp_path, "v2.0.1", middle)
    assert github.writes == []


def test_non_ancestor_previous_release_fails_without_publishing(repo, tmp_path):
    commit(repo, "root")
    repo("checkout", "-b", "other")
    commit(repo, "other", "v2.0.0")
    repo("checkout", "main")
    current = commit(repo, "current", "v2.0.1")
    github = FakeGitHub([Release("v2.0.0", "old release")])

    with pytest.raises(ValueError, match="not an ancestor"):
        release(github, tmp_path, "v2.0.1", current)
    assert github.writes == []


@pytest.mark.platforms("posix")
def test_release_cli_creates_notes_with_github_cli(repo, tmp_path):
    previous = commit(repo, "previous", "v2.0.0")
    sha = commit(repo, "from the command line", "v2.0.1")
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    gh = bin_dir / "gh"
    gh.write_text(
        "#!/usr/bin/env python3\n"
        "import json, os, pathlib, sys\n"
        "args = sys.argv[1:]\n"
        "if args[0] == 'api':\n"
        "    print(json.dumps([[{'tag_name': 'v2.0.0', 'body': 'old', "
        "'draft': False, 'prerelease': False}], []]))\n"
        "else:\n"
        "    assert args[:3] == ['release', 'create', 'v2.0.1']\n"
        "    assert '--verify-tag' in args\n"
        "    notes = pathlib.Path(args[args.index('--notes-file') + 1]).read_text()\n"
        "    pathlib.Path(os.environ['FAKE_GH_OUTPUT']).write_text(json.dumps(notes))\n",
        encoding="utf-8",
    )
    gh.chmod(0o755)
    output = tmp_path / "created.json"
    script = Path(__file__).resolve().parents[2] / "scripts/releases/unitalk_release_notes.py"
    env = {**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
           "FAKE_GH_OUTPUT": str(output)}
    subprocess.run(
        [sys.executable, "-S", str(script), "--repo", "example/unitalk",
         "--repo-url", "https://github.com/example/unitalk", "--tag", "v2.0.1",
         "--commit", sha, "--image", "registry/image:v2.0.1", "--digest", "sha256:123"],
        cwd=tmp_path, env=env, check=True,
    )
    body = json.loads(output.read_text(encoding="utf-8"))
    assert f"https://github.com/example/unitalk/commit/{sha}" in body
    assert f"/commit/{previous}" not in body
    assert "Changes since [v2.0.0]" in body
    assert "from the command line" in body
    assert "sha256:123" in body
