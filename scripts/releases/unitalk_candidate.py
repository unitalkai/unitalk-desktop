"""Resolve a merged release PR to its approved and CI-tested main commit."""
from __future__ import annotations

import json
import os
import re
import subprocess

from scripts.releases.unitalk_release_notes import GitHub, patch_number


MARKER = ".github/unitalk-release-candidate"
BRANCH = "automation/unitalk-release"
CI_GATE = "All required checks pass (v2)"


def git(*args: str) -> str:
    return subprocess.check_output(["git", *args], encoding="utf-8", timeout=120).strip()


def api(repo: str, path: str, *args: str):
    return json.loads(subprocess.check_output(["gh", "api", *args, f"repos/{repo}/{path}"], timeout=120))


def rows(repo: str, path: str, key: str | None = None):
    for page in api(repo, path, "--paginate", "--slurp"):
        yield from page[key] if key else page


def verify_marker(merged: str, head: str) -> str:
    candidate = git("show", f"{merged}:{MARKER}")
    if not re.fullmatch("[0-9a-f]{40}", candidate):
        raise ValueError("Expected a full candidate commit SHA")
    if git("show", "-s", "--format=%P", head) != candidate:
        raise ValueError("Release PR must be one marker commit atop the candidate")
    if git("show", f"{head}:{MARKER}") != candidate:
        raise ValueError("Merged marker differs from the reviewed candidate")
    for base, tip in [(candidate, head), (f"{merged}^1", merged)]:
        if git("diff", "--name-only", base, tip) != MARKER:
            raise ValueError("Release PR must change only the candidate marker")
    git("merge-base", "--is-ancestor", candidate, f"{merged}^1")
    return candidate


def verify_review(repo: str, merged: str) -> str:
    pulls = rows(repo, f"commits/{merged}/pulls")
    matches = [p for p in pulls if p["merged_at"] and p["merge_commit_sha"] == merged
               and p["base"]["ref"] == "main" and p["head"]["ref"] == BRANCH
               and (p["head"]["repo"] or {}).get("full_name") == repo]
    if len(matches) != 1:
        raise ValueError("Marker change must come from the merged Unitalk release PR")
    pr = matches[0]
    head = pr["head"]["sha"]
    # Squash/rebase merges need not contain the original reviewed head.
    git("fetch", "origin", f"refs/pull/{pr['number']}/head")
    if git("rev-parse", "FETCH_HEAD") != head:
        raise ValueError("Release PR head changed")
    candidate = verify_marker(merged, head)
    require_approval(repo, pr["number"], head)
    return candidate


def require_approval(repo: str, pr: int, head: str) -> None:
    reviews = rows(repo, f"pulls/{pr}/reviews")
    latest = {r["user"]["login"]: r for r in reviews if r["state"] in
              {"APPROVED", "CHANGES_REQUESTED", "DISMISSED"}}
    for login, review in latest.items():
        if review["state"] == "APPROVED" and review["commit_id"] == head:
            if api(repo, f"collaborators/{login}/permission")["permission"] in {"write", "admin"}:
                return
    raise ValueError("A maintainer must approve the exact release PR head before merge")


def verify_ci(repo: str, candidate: str) -> None:
    path = f"actions/workflows/ci.yaml/runs?branch=main&event=push&head_sha={candidate}&per_page=1"
    runs = api(repo, path)["workflow_runs"]
    if not runs or runs[0]["head_sha"] != candidate or runs[0]["conclusion"] != "success":
        raise ValueError("Candidate main CI is missing, pending, or unsuccessful")
    run = runs[0]
    # The default jobs filter returns the latest execution of each job, including
    # earlier successful jobs retained across a 'rerun failed jobs' attempt.
    jobs_path = f"actions/runs/{run['id']}/jobs?per_page=100"
    if not any(j["name"] == CI_GATE and j["conclusion"] == "success"
               for j in rows(repo, jobs_path, "jobs")):
        raise ValueError("Candidate lacks the successful aggregate CI job")


def main() -> None:
    repo = os.environ["GITHUB_REPOSITORY"]
    candidate = verify_review(repo, os.environ["GITHUB_SHA"])
    releases = [r for r in GitHub(repo).releases() if patch_number(r.tag) is not None
                and not r.draft and not r.prerelease]
    if releases:
        latest = max(releases, key=lambda r: patch_number(r.tag))
        prior = git("rev-parse", f"refs/tags/{latest.tag}^{{commit}}")
        if prior == candidate:
            print("Candidate already published.")
            return
        git("merge-base", "--is-ancestor", prior, candidate)
    verify_ci(repo, candidate)
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        print(f"commit={candidate}", file=output)


if __name__ == "__main__":
    main()
