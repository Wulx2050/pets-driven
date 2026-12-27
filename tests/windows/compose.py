"""Exercise local Windows Graphics Capture against the synthetic chat pane only."""

import json
import os
import queue
import subprocess
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BIN = ROOT / "target"
ENV = dict(os.environ, PETS_DRIVEN_LAB="1")


class Child:
    def __init__(self, *args):
        self.process = subprocess.Popen(
            args,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
            encoding="utf8",
            env=ENV,
            creationflags=0x08000000,
        )
        self.q = queue.Queue()
        threading.Thread(target=self.read, daemon=True).start()

    def read(self):
        for line in self.process.stdout:
            self.q.put(line.strip())
        self.q.put(None)

    def next(self, timeout=10):
        result = self.q.get(timeout=timeout)
        assert result is not None, self.process.poll()
        return result

    def send(self, value):
        self.process.stdin.write(value + "\n")
        self.process.stdin.flush()

    def close(self):
        if self.process.poll() is None:
            self.process.stdin.close()
            try:
                self.process.wait(timeout=8)
            except subprocess.TimeoutExpired:
                self.process.kill()
                raise


def run():
    pane = Child(BIN / "fixture/HarnessFixture.exe")
    try:
        hwnd = int(pane.next())
        backdrop = Child(BIN / "release/native/HarnessBackdrop.exe", "--pipe")
        try:
            for index, name in enumerate(("codex", "antigravity", "deepseek")):
                pane.send("dark")
                assert pane.next() == "ok"
                target = {"App": index, "Handle": hwnd, "Process": pane.process.pid}
                backdrop.send(json.dumps({"Opacity": 32, "Targets": [target]}))
                start = time.monotonic()
                while True:
                    rows = json.loads(backdrop.next())
                    if any(
                        r["app"] == name and r["attached"] and r["visible"]
                        for r in rows
                    ):
                        break
                    if time.monotonic() - start > 3:
                        pane.send("dark")
                        assert pane.next() == "ok"
                    assert time.monotonic() - start < 12, rows
                if index == 0:
                    pane.send("minimize")
                    assert pane.next() == "ok"
                    start = time.monotonic()
                    while any(r["attached"] for r in json.loads(backdrop.next())):
                        assert time.monotonic() - start < 9
                    pane.send("restore")
                    assert pane.next() == "ok"
                    start = time.monotonic()
                    while not any(r["visible"] for r in json.loads(backdrop.next())):
                        assert time.monotonic() - start < 10
                    print("Minimize, release and restore passed", flush=True)
                for mode in ("dark", "light"):
                    for attempt in range(3):
                        pane.send(mode)
                        assert pane.next() == "ok"
                        time.sleep(1.25)
                        pane.send("check " + name + "-" + mode)
                        result = json.loads(pane.next())
                        if result["front"]:
                            break
                    print(name, mode, rows, result, flush=True)
                    assert result["front"] and result["clickable"]
                    assert result["ink"] == result["expected"]
                    assert result["flat"] == result["original"]
                    assert result["diff"] > result["total"] * 0.24
        finally:
            backdrop.close()
    finally:
        pane.close()


if __name__ == "__main__":
    run()
