"""Release links remain bound to the staged artifact receipt."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

import pytest

from scripts.releases.unitalk_assets import add_installer_link, verify_public_size


def test_windows_links_are_independent_and_retry_safe():
    commit = "a" * 40
    tag = "v2.0.0"
    row = {"path": "attempt-1/Unitalk-2.0.0-win-x64.msix", "size": 5, "sha256": "b" * 64}
    receipt = {"schema": 1, "tag": tag, "commit": commit, "name": "win32-x64", "files": [row]}
    body = add_installer_link("Container: image\n", receipt, tag, commit, "x64", "https://downloads.unitalk.ai")
    assert "https://downloads.unitalk.ai/releases/tag/v2.0.0/attempt-1/Unitalk-2.0.0-win-x64.msix" in body
    assert row["sha256"] in body
    assert add_installer_link(body, receipt, tag, commit, "x64", "https://downloads.unitalk.ai") == body
    arm = {"schema": 1, "tag": tag, "commit": commit, "name": "win32-arm64",
           "files": [{**row, "path": "attempt-1/Unitalk-2.0.0-win-arm64.msix"}]}
    both = add_installer_link(body, arm, tag, commit, "arm64", "https://downloads.unitalk.ai")
    assert "Windows x64 installer" in both and "Windows arm64 installer" in both
    assert add_installer_link(both, receipt, tag, commit, "x64", "https://downloads.unitalk.ai") == both
    with pytest.raises(ValueError, match="identity mismatch"):
        add_installer_link(body, receipt, tag, "c" * 40, "x64", "https://downloads.unitalk.ai")


def test_public_installer_must_exist_with_the_receipt_size():
    class Handler(BaseHTTPRequestHandler):
        def do_HEAD(self):
            self.send_response(200)
            self.send_header("Content-Length", "5")
            self.end_headers()

        def log_message(self, *_args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    worker = Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        url = f"http://127.0.0.1:{server.server_port}/installer.msix"
        verify_public_size(url, 5)
        with pytest.raises(ValueError, match="wrong size"):
            verify_public_size(url, 6)
    finally:
        server.shutdown()
        worker.join()
        server.server_close()
