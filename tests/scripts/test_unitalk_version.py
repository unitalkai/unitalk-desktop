"""Unitalk release numbers are stable across retries of a workflow run."""
import pytest

from scripts.releases.unitalk_version import version_for_run


def test_first_run_and_following_runs():
    assert version_for_run(1) == "2.0.0"
    assert version_for_run(2) == "2.0.1"
    assert version_for_run(12) == "2.0.11"


def test_invalid_run_number_is_rejected():
    with pytest.raises(ValueError, match="start at one"):
        version_for_run(0)
