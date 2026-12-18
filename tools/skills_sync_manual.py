"""Migrate the pre-Webapp Hermes manual without discarding profile-owned references."""

import hashlib
import re
from pathlib import Path

from utils.files import atomic_write_bytes


# SHA-256 of files in the upstream manual at 0aab6dcf8b, before the Unitalk
# distribution. Check individual files: profiles can extend its routing table
# and keep their own notes alongside otherwise untouched upstream references.
_OLD_GUIDE = "c14f545a0a0dd00cb009408faedad563878d78039a7c7a80369aac847cdfb7f8"
_OLD_REFERENCES = {
    "background-systems.md": "6fcab147215c2e52716fe1ae650ed8972e3ad13f7a50477fb5ca6082adca143b",
    "cli-reference.md": "d1ceaa55fd1cb0ed11c1b15dde254ea755850924b477fbdac0a2a3fe5a537f27",
    "configuration.md": "60e98213eda62521ec21fdc10dc916fb30858025de34e52437482ef68a2fcfe1",
    "contributor-guide.md": "c92ea1a35fff35a665bfd19618198960d3afac10dab793f9372e16fb45895059",
    "delegate-task-concurrency-diagnosis.md": "41019dd37c0c048b002d3639fe01455513b5c9aba142a21ff9c3bd4c7718a77b",
    "desktop-plugins.md": "5f043c22ee1fc72cac041c3ef060b5bb6b6cc6dc36de0040319ad2107d493fe7",
    "native-mcp.md": "ded08718d2eb141262a31b323f8e66eeb40f35e074e1f0e70abb76860891ec92",
    "projects-and-folders.md": "3ef1588e84a454b4cb3c08dc11519eca3c46208dd4d443124cafbb5d4ec0d55a",
    "providers-and-models.md": "7eb85c6f7c70685b2684964fd8978e3a3a29b71e2aa5806380736a9a95bce317",
    "slash-commands.md": "690dc6c2543dfa028bbf2918c229f27f4962e9d897fce25ebb1de67d56f3b822",
    "troubleshooting.md": "41be52557d43230ff64d78a57c41c592fbd178cab6072ee3a436940d4a078306",
    "webhooks.md": "f668c57d1900e249cb4b54e5d624e9aacb399ecf1452f9b258a1bf857ffa8a42",
}
_TABLE = b"| User wants... | Load |\n|---|---|\n"
_REFERENCE_ROW = re.compile(rb"\| [^\n]+ \| `references/([\w.-]+\.md)` \|\n")


def migrate_extended_manual(source: Path, dest: Path) -> bool:
    """Refresh proven stock bytes; publish the updated index last so a retry can finish."""
    guide = dest / "SKILL.md"
    refs = dest / "references"
    if guide.is_symlink() or not guide.is_file() or refs.is_symlink() or not refs.is_dir():
        return False
    previous = guide.read_bytes()
    if b"\nversion: 3.3.0\n" not in previous:
        return False
    rows = []
    for match in _REFERENCE_ROW.finditer(previous):
        name = match[1].decode("ascii")
        if not (source / "references" / name).exists() and (refs / name).is_file():
            rows.append(match[0])
    base = previous
    for row in rows:
        base = base.replace(row, b"", 1)
    if hashlib.sha256(base).hexdigest() != _OLD_GUIDE:
        return False
    current = (source / "SKILL.md").read_bytes()
    connector = "unitalk-hosted-connectors.md"
    stock_refs = source / "references"
    if _TABLE not in current or current == base or not (stock_refs / connector).is_file():
        return False
    for name, digest in _OLD_REFERENCES.items():
        target = refs / name
        if target.is_symlink() or not target.is_file() or not (stock_refs / name).is_file():
            continue
        if hashlib.sha256(target.read_bytes()).hexdigest() == digest:
            atomic_write_bytes(target, (stock_refs / name).read_bytes())
    if not (refs / connector).exists() and not (refs / connector).is_symlink():
        atomic_write_bytes(refs / connector, (stock_refs / connector).read_bytes())
    atomic_write_bytes(guide, current.replace(_TABLE, _TABLE + b"".join(rows), 1))
    return True
