"""Publish Unitalk releases with the commits since the previous release."""
from __future__ import annotations

import argparse
import html
import json
import re
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote


START = "<!-- unitalk-commits:start -->"
END = "<!-- unitalk-commits:end -->"
TAG = re.compile(r"v2\.0\.(0|[1-9][0-9]*)\Z")


@dataclass(frozen=True)
class Release:
    tag: str
    body: str
    draft: bool = False
    prerelease: bool = False


class GitHub:
    def __init__(self, repo: str):
        self.repo = repo

    def releases(self) -> list[Release]:
        result = subprocess.run(
            ["gh", "api", "--paginate", "--slurp", f"repos/{self.repo}/releases?per_page=100"],
            check=True, capture_output=True, text=True, timeout=120,
        )
        pages = json.loads(result.stdout)
        return [
            Release(row["tag_name"], row["body"] or "", row["draft"], row["prerelease"])
            for page in pages for row in page
        ]

    def write(self, release: Release, *, create: bool) -> None:
        with tempfile.TemporaryDirectory() as directory:
            notes = Path(directory) / "notes.md"
            notes.write_text(release.body, encoding="utf-8")
            command = ["gh", "release", "create" if create else "edit", release.tag,
                       "--repo", self.repo, "--notes-file", str(notes)]
            if create:
                command += ["--verify-tag", "--title", f"Unitalk {release.tag}"]
            subprocess.run(command, check=True, timeout=120)


class Git:
    def __init__(self, root: Path):
        self.root = root

    def run(self, *args: str) -> str:
        return subprocess.run(
            ["git", *args], cwd=self.root, check=True, capture_output=True, text=True, timeout=120,
        ).stdout

    def commit(self, tag: str) -> str:
        return self.run("rev-parse", "--verify", f"refs/tags/{tag}^{{commit}}").strip()

    def commits(self, commit: str, previous: str | None) -> list[tuple[str, str]]:
        if previous:
            result = subprocess.run(
                ["git", "merge-base", "--is-ancestor", previous, commit],
                cwd=self.root, capture_output=True, check=False, timeout=120,
            )
            if result.returncode == 1:
                raise ValueError(f"Previous release commit {previous} is not an ancestor of {commit}")
            result.check_returncode()
            revision = f"{previous}..{commit}"
            args = (revision,)
        else:
            args = ("-1", commit)
        fields = self.run("log", "--format=%H%x00%s", "-z", *args).rstrip("\0").split("\0")
        if fields == [""]:
            return []
        return list(zip(fields[::2], fields[1::2], strict=True))


def patch_number(tag: str) -> int | None:
    match = TAG.fullmatch(tag)
    return int(match.group(1)) if match else None


def commit_section(git: Git, repo_url: str, tag: str, previous: str | None) -> str:
    commit = git.commit(tag)
    previous_commit = git.commit(previous) if previous else None
    if previous:
        base = f"{repo_url}/releases/tag/{quote(previous, safe='')}"
        heading = f"Changes since [{previous}]({base}):"
    else:
        heading = "No previous Unitalk release."
    rows = []
    for sha, subject in git.commits(commit, previous_commit):
        subject = re.sub(r"([\\`*_{}\[\]()#!|])", r"\\\1", html.escape(subject, quote=False))
        rows.append(f"- [`{sha[:12]}`]({repo_url}/commit/{sha}) {subject}")
    if not rows:
        rows.append("No new commits.")
    return "\n".join([START, "## Commits", "", heading, "", *rows, END])


def update_section(body: str, section: str) -> str:
    if body.count(START) != body.count(END) or body.count(START) > 1:
        raise ValueError("Invalid Unitalk commit section markers")
    if START not in body:
        return body.rstrip() + "\n\n" + section + "\n"
    start, end = body.index(START), body.index(END)
    if end < start:
        raise ValueError("Invalid Unitalk commit section markers")
    return body[:start] + section + body[end + len(END):]


def publish(github: GitHub, git: Git, repo_url: str, tag: str, commit: str,
            image: str, digest: str) -> None:
    number = patch_number(tag)
    if number is None or git.commit(tag) != commit:
        raise ValueError("Release tag does not match the Unitalk release commit")
    releases = github.releases()
    current = next((release for release in releases if release.tag == tag), None)
    is_new = current is None
    if current and (current.draft or current.prerelease or digest not in current.body):
        raise ValueError("Existing release does not match the published image")
    if current is None:
        current = Release(
            tag, f"Container: `{image}`\nDigest: `{digest}`\nCommit: `{commit}`\n\n"
                 "Signed Windows installer links appear below after their builds finish.",
        )
        releases.append(current)

    published = sorted(
        ((patch, release) for release in releases
         if (patch := patch_number(release.tag)) is not None
         and not release.draft and not release.prerelease),
        key=lambda item: item[0],
    )
    changes = []
    previous = None
    for patch, release in published:
        if patch >= number:
            section = commit_section(git, repo_url, release.tag, previous)
            body = update_section(release.body, section)
            if body != release.body:
                changes.append(Release(release.tag, body))
        previous = release.tag

    for release in changes:
        github.write(release, create=is_new and release.tag == tag)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("repo", "repo-url", "tag", "commit", "image", "digest"):
        parser.add_argument(f"--{name}", required=True)
    args = parser.parse_args()
    publish(GitHub(args.repo), Git(Path.cwd()), args.repo_url.rstrip("/"), args.tag,
            args.commit, args.image, args.digest)


if __name__ == "__main__":
    main()
