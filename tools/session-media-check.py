"""Windows integration checks using disposable Brave profiles and a loopback server.

From the repository root, run with Python 3.10+ and a built Gamblium binary:
    python tools/session-media-check.py target/debug/gamblium.exe sessions media

Requires the native bridge installed. Media requires ffmpeg and installed yt-dlp.
"""

import argparse
import json
import os
import subprocess
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("binary", type=Path)
parser.add_argument("checks", nargs="+", choices=["sessions", "media", "tabs"])
args = parser.parse_args()
if os.name != "nt" or not __debug__:
    parser.error("Run on Windows with assertions enabled")
binfile = args.binary.resolve(strict=True)
root = Path(tempfile.mkdtemp(prefix="gamblium-copy-check-"))
print("Disposable profile", root, flush=True)
env = dict(
    os.environ,
    LOCALAPPDATA=str(root),
    GAMBLIUM_HOME=str(Path(__file__).resolve().parents[1]),
)
tools = Path(os.environ["LOCALAPPDATA"]) / "Gamblium/app/media"
env["GAMBLIUM_MEDIA_TOOLS"] = str(tools)
files = {}
requests = []


class Fixture(BaseHTTPRequestHandler):
    def do_GET(self):
        requests.append(self.path)
        body = files.get(
            self.path, b"<!doctype html><title>Local test</title><p>Offline fixture</p>"
        )
        self.send_response(200)
        self.send_header("Cache-Control", "no-store")
        self.send_header(
            "Content-Type", "video/mp4" if self.path in files else "text/html"
        )
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    do_HEAD = do_GET

    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), Fixture)
threading.Thread(target=server.serve_forever, daemon=True).start()
base = "http://127.0.0.1:" + str(server.server_port)


def call(*args):
    p = subprocess.run(
        [binfile, *args], env=env, capture_output=True, text=True, timeout=135
    )
    if p.returncode:
        raise RuntimeError((args, p.stdout[:300], p.stderr[:300]))
    return json.loads(p.stdout)


def cli(*args):
    return call("cli", *args)


def states():
    return {s["name"]: s for s in cli("list", "verbose=true")["sessions"]}


def close(name):
    return cli("close", name, "--keep-unpacked")


def test_media():
    folder = root / "clips"
    folder.mkdir()
    jobs = root / "Gamblium/downloads"
    jobs.mkdir(parents=True, exist_ok=True)
    for color in ["red", "blue"]:
        file = root / (color + ".mp4")
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=c=" + color + ":s=128x96:d=1",
                "-an",
                "-c:v",
                "mpeg4",
                str(file),
            ],
            check=True,
        )
        files["/" + color + ".mp4"] = file.read_bytes()

    def save(color):
        job = {"red": "1000000000000001", "blue": "1000000000000002"}[color]
        url = "/" + color + ".mp4"
        (jobs / (job + ".args.json")).write_text(
            json.dumps(
                dict(
                    id=job,
                    url=base + url,
                    folder=str(folder),
                    quality="best",
                    title="Shared 100% title",
                    referer=base + "/watch",
                    private=True,
                )
            )
        )
        call("media", "run", job)
        state = json.loads((jobs / (job + ".json")).read_text(encoding="utf8"))
        assert state["state"] == "done", state
        path = Path(state["path"])
        assert path.parent == folder and path.read_bytes() == files[url], path
        return path

    with ThreadPoolExecutor(2) as pool:
        a, b = pool.map(save, ["red", "blue"])
    assert a != b and save("red") == a and len(list(folder.glob("*.mp4"))) == 2
    print(
        "PASS simultaneous clips, distinct content, stable retry",
        a.name,
        b.name,
        flush=True,
    )


def test_sessions():
    initial = cli("create", "qa-original", "--test")["session"]
    assert Path(initial["folder"]).is_relative_to(root)

    def open_page(name):
        assert cli(name, "open", base + "/sample", "wait=true")["ok"]

    def value(name, code):
        result = cli(name, "eval", "code=" + code)
        assert result["ok"], result
        return result.get("value", result.get("result", result))

    open_page("qa-original")
    assert (
        value(
            "qa-original",
            "document.cookie='sample=original; Max-Age=3600; Path=/'; document.cookie",
        )
        == "sample=original"
    )
    assert (
        value(
            "qa-original",
            "localStorage.setItem('qa','original'); localStorage.getItem('qa')",
        )
        == "original"
    )
    assert close("qa-original")["session"]["state"] == "stopped"
    clone = cli("clone", "qa-original", "qa-clone")
    assert clone["tabs"] == 1, clone
    now = states()
    assert (
        now["qa-original"]["state"] == "stopped"
        and now["qa-clone"]["state"] == "hidden"
    ), now
    print("PASS stopped clone and restored tab", flush=True)
    open_page("qa-clone")
    assert value("qa-clone", "localStorage.getItem('qa') || 'empty'") == "empty"
    value("qa-clone", "localStorage.setItem('qa','clone'); true")
    assert value("qa-clone", "document.cookie") == "sample=original"
    assert (
        value("qa-clone", "document.cookie='sample=clone; Path=/'; document.cookie")
        == "sample=clone"
    )
    cli("fork", "qa-fork", "from=qa-original")
    now = states()
    assert (
        now["qa-original"]["state"] == "stopped" and now["qa-fork"]["state"] == "hidden"
    )
    assert len({s["folder"] for s in now.values()}) == 3
    assert not any(
        t.get("url", "").startswith(base)
        for t in cli("qa-fork", "tabs", "verbose=true")["tabs"]
    )
    print("PASS stopped fork, distinct directories and no copied tabs", flush=True)
    open_page("qa-fork")
    assert value("qa-fork", "document.cookie") == "sample=original"
    assert value("qa-fork", "localStorage.getItem('qa') || 'empty'") == "empty"
    open_page("qa-original")
    assert value("qa-original", "localStorage.getItem('qa')") == "original"
    assert value("qa-original", "document.cookie") == "sample=original"
    print("PASS source data preserved, clone writes isolated", flush=True)
    before = states()["qa-original"]["pid"]
    cli("clone", "qa-original", "qa-running-copy")
    assert states()["qa-original"]["pid"] == before
    print("PASS running source retained its PID", flush=True)
    open_page("qa-running-copy")
    assert value("qa-running-copy", "localStorage.getItem('qa') || 'empty'") == "empty"
    close("qa-original")
    assert states()["qa-original"]["state"] == "stopped"
    for n in ["qa-clone", "qa-fork", "qa-running-copy"]:
        close(n)
    cli("create", "qa-five", "--test")
    cli("create", "qa-six", "--test")
    now = states()
    assert len(now) == len({s["id"] for s in now.values()}) == 6
    assert len({s["folder"] for s in now.values()}) == 6
    for name, marker in [("qa-five", "five"), ("qa-six", "six")]:
        open_page(name)
        assert value(name, "document.cookie || 'empty'") == "empty"
        assert value(name, "localStorage.getItem('qa') || 'empty'") == "empty"
        assert (
            value(
                name,
                "localStorage.setItem('qa','"
                + marker
                + "'); localStorage.getItem('qa')",
            )
            == marker
        )
    assert value("qa-five", "localStorage.getItem('qa')") == "five"
    print("PASS six named sessions and independent local storage", flush=True)


def test_tabs():
    name = "qa-tabs"
    cli("create", name, "--test")
    paths = [f"/tab{i}" for i in range(10)]
    for path in paths:
        assert cli(name, "open", base + path, "background=true", "wait=true")["ok"]
    close(name)
    requests.clear()
    cli(name, "tabs", "verbose=true")
    print(
        "Document requests before the session was ready:",
        [p for p in requests if p in paths],
        flush=True,
    )
    requests.clear()
    time.sleep(2)
    tabs = cli(name, "tabs", "verbose=true")["tabs"]
    restored = {t["url"]: t for t in tabs if t["url"].startswith(base)}
    assert set(restored) == {base + p for p in paths}
    assert all(t["state"] == "asleep" for t in restored.values()), (
        [(t["url"], t["state"]) for t in tabs],
        requests,
    )
    assert not set(paths).intersection(requests), requests
    png = root / "capture.png"
    tab_id = restored[base + "/tab3"]["id"]
    assert cli(name, "screenshot", f"tab={tab_id}", f"out={png}")["ok"]
    assert png.read_bytes().startswith(b"\x89PNG\r\n\x1a\n")
    assert set(paths).intersection(requests) == {"/tab3"}, requests
    after = cli(name, "tabs", "verbose=true")["tabs"]
    assert all(
        t["state"] == "asleep"
        for t in after
        if t["url"] in restored and t["id"] != tab_id
    )
    print("PASS ten sleeping tabs and single-tab screenshot", flush=True)


try:
    if "media" in args.checks:
        test_media()
    if "sessions" in args.checks:
        test_sessions()
    if "tabs" in args.checks:
        test_tabs()
finally:
    server.shutdown()
    server.server_close()
    if {"sessions", "tabs"}.intersection(args.checks):
        for name, s in states().items():
            if (
                name.startswith("qa-")
                and Path(s["folder"]).is_relative_to(root)
                and s["state"] != "stopped"
            ):
                close(name)
        assert all(s["state"] == "stopped" for s in states().values())
    print("Disposable test data retained at", root)
