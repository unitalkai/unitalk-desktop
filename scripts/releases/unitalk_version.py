"""Version a Unitalk release workflow run without sharing mutable counters."""
from __future__ import annotations

import argparse


def version_for_run(run_number: int) -> str:
    if run_number < 1:
        raise ValueError("GitHub run numbers start at one")
    return f"2.0.{run_number - 1}"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run_number", type=int)
    args = parser.parse_args()
    print(version_for_run(args.run_number))


if __name__ == "__main__":
    main()
