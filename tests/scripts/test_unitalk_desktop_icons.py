"""The release renderer must package Unitalk artwork, not upstream Hermes art."""
import os
from pathlib import Path
import shutil
import subprocess
import sys

import pytest
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]


def test_web_icons_build_without_desktop_sources(tmp_path):
    source = tmp_path / "source"
    assets = source / "assets"
    assets.mkdir(parents=True)
    shutil.copytree(ROOT / "assets/backgrounds", assets / "backgrounds")
    for name in ("nous-girl-black.svg", "nous-girl-white.svg"):
        shutil.copy2(ROOT / "assets" / name, assets / name)
    output = tmp_path / "icons"
    result = subprocess.run(
        [sys.executable, "-I", str(ROOT / "scripts/generate_icons.py"),
         "--source", str(source), "--out", str(output), "--web-only"],
        text=True, capture_output=True, timeout=30, check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert Image.open(output / "web/public/favicon.ico").format == "ICO"
    assert not (output / "apps/desktop").exists()


@pytest.mark.parametrize("tag", ["v1.2.3", "canary.20261026T180000Z-v1.2.3"])
def test_packaging_icons_keep_unitalk_logo(tmp_path, tag):
    env = {**os.environ, "HERMES_PAYLOAD_TAG": tag}
    env.pop("HERMES_BUILD_COMMIT", None)
    result = subprocess.run(
        [sys.executable, "-I", str(ROOT / "scripts/generate_icons.py"),
         "--source", str(ROOT), "--out", str(tmp_path)],
        env=env, text=True, capture_output=True, timeout=180, check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    for relative in (
        "apps/desktop/assets/icon.png",
        "apps/desktop/assets/appx/Square150x150Logo.png",
        "apps/desktop/packaging/dmg-volume.icns",
        "apps/desktop/public/apple-touch-icon.png",
    ):
        source = Image.open(ROOT / relative).convert("RGBA")
        generated = Image.open(tmp_path / relative).convert("RGBA")
        assert generated.size == source.size
        # Channel decoration lives at the edge; the Unitalk mark remains intact.
        width, height = source.size
        box = (width // 4, height // 4, width * 3 // 4, height * 3 // 4)
        assert source.crop(box).tobytes() == generated.crop(box).tobytes()
