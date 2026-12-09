"""Link receipt-verified Unitalk Windows installers from a GitHub release."""
from __future__ import annotations

import argparse
import http.client
import re
from pathlib import Path
from urllib.parse import urlparse

from scripts.releases import handoff, r2


def add_installer_link(body: str, receipt: dict, tag: str, commit: str, arch: str, base: str) -> str:
    if arch not in {"x64", "arm64"}:
        raise ValueError("Unsupported Windows architecture")
    files = handoff.validate_receipt(receipt, tag, commit, f"win32-{arch}")
    if len(files) != 1 or not files[0]["path"].lower().endswith(".msix"):
        raise ValueError("Windows receipt must describe exactly one MSIX")
    row = files[0]
    url = r2.public_artifact_url(base, r2.staging_key_for(tag, row["path"]))
    start = f"<!-- unitalk-windows-{arch}:start -->"
    end = f"<!-- unitalk-windows-{arch}:end -->"
    section = f"{start}\n[Windows {arch} installer]({url}) · SHA-256: `{row['sha256']}`\n{end}"
    if (start in body) != (end in body) or body.count(start) > 1 or body.count(end) > 1:
        raise ValueError("Invalid Windows release-note markers")
    if start in body:
        pattern = re.escape(start) + r".*?" + re.escape(end)
        body, count = re.subn(pattern, lambda _: section, body, flags=re.DOTALL)
        if count != 1:
            raise ValueError("Invalid Windows release-note markers")
        return body
    return body.rstrip() + "\n\n" + section + "\n"


def verify_public_size(url: str, expected_size: int) -> None:
    parsed = urlparse(url)
    connection_type = http.client.HTTPSConnection if parsed.scheme == "https" else http.client.HTTPConnection
    conn = connection_type(parsed.hostname, parsed.port, timeout=60)
    try:
        conn.request("HEAD", parsed.path)
        response = conn.getresponse()
        if response.status != 200 or response.getheader("Content-Length") != str(expected_size):
            raise ValueError("Public Windows installer is unavailable or has the wrong size")
    finally:
        conn.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("tag", "commit", "arch", "base"):
        parser.add_argument(f"--{name}", required=True)
    parser.add_argument("--notes", required=True, type=Path)
    args = parser.parse_args()
    receipt = handoff.read_receipt(args.tag, args.commit, f"win32-{args.arch}", public_base=args.base)
    body = add_installer_link(args.notes.read_text(encoding="utf-8-sig"), receipt, args.tag, args.commit, args.arch, args.base)
    row = receipt["files"][0]
    verify_public_size(r2.public_artifact_url(args.base, r2.staging_key_for(args.tag, row["path"])), row["size"])
    args.notes.write_text(body, encoding="utf-8")


if __name__ == "__main__":
    main()
