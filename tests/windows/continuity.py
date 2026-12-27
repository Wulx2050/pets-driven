"""Run the actual HWND capture and presentation path behind all displays."""

import ctypes
import json
import os
from pathlib import Path
import queue
import subprocess
import sys
import threading
import time


def main():
    fixture, engine = (Path(x).resolve(strict=True) for x in sys.argv[1:3])
    movie = Path(sys.argv[3]).resolve(strict=True) if len(sys.argv) > 3 else None
    env = {**os.environ, "PETS_DRIVEN_LAB": "1", "PETS_DRIVEN_PARK": "1",
           "PETS_DRIVEN_DIAGNOSTIC": "1"}
    opts = dict(stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf8",
                creationflags=subprocess.CREATE_NO_WINDOW, env=env)
    with subprocess.Popen([fixture], **opts) as doc:
        hwnd = int(doc.stdout.readline())

        def paint(scene):
            doc.stdin.write(f"chat-{scene}\n")
            doc.stdin.flush()
            assert doc.stdout.readline().strip() == "ok"

        paint("a")
        with subprocess.Popen([engine, "--pipe"], stderr=subprocess.PIPE, **opts) as helper:
            report, events = queue.Queue(), []
            def records():
                for line in helper.stdout:
                    report.put(json.loads(line.lstrip("\ufeff")))

            def log():
                for line in helper.stderr:
                    events.append(line.strip())
                    print(line.strip(), flush=True)

            threading.Thread(target=records, daemon=True).start()
            threading.Thread(target=log, daemon=True).start()
            try:
                def apply(file=None, animate=True, contain=False):
                    item = {"App": 0, "Handle": hwnd, "Process": doc.pid}
                    if file:
                        item["Media"] = {"File": str(file), "Animate": animate,
                                         "Contain": contain, "Fps": 30}
                    helper.stdin.write(json.dumps({"Opacity": 78, "Targets": [item]}) + "\n")
                    helper.stdin.flush()

                apply(movie)

                def wait_for(predicate):
                    limit = time.monotonic() + 8
                    while time.monotonic() < limit:
                        rows = report.get(timeout=8)
                        if rows and predicate(rows[0]):
                            return rows[0]
                    raise AssertionError(rows)

                first = wait_for(lambda row: row.get("visible") and row.get("stage"))
                assert first["stage"]["hwnd"] == hwnd
                if movie:
                    assert first.get("media") == "playing", first
                time.sleep(.3)
                for scene, dwell in (("empty", .68), ("b", .68), ("photo", .82),
                                     ("a", .82), ("split", .74), ("b", .81),
                                     ("dialog", .6), ("b", .6), ("media", .79), ("a", .86),
                                     ("empty", .09), ("b", .08), ("dim", .09), ("photo", .24),
                                     ("a", .63)):
                    print(">", scene, flush=True)
                    paint(scene)
                    time.sleep(dwell)
                while not report.empty():
                    report.get_nowait()
                last = wait_for(lambda row: row.get("visible") and row.get("stage"))
                assert first["stage"] == last["stage"]
                if movie:
                    assert last["media"] == "playing"
                    paint("photo")
                    wait_for(lambda row: row.get("media") == "paused")
                    paint("a")
                    wait_for(lambda row: row.get("media") == "playing")
                    apply(movie, animate=False, contain=True)
                    wait_for(lambda row: row.get("media") == "still")
                    apply(movie.with_name("missing-file.mp4"))
                    wait_for(lambda row: row.get("media") == "fallback" and row["visible"])
                    apply(movie)
                    wait_for(lambda row: row.get("media") == "playing")
                    apply()
                    wait_for(lambda row: row.get("media") is None and row["visible"])
                    print("OK media pause, resume, first frame, fallback and reset", flush=True)
                for marker in ("overlay shown", "fade-in complete"):
                    assert sum(marker in msg for msg in events) == 1, marker
                assert sum("preview: dim" in msg for msg in events) >= 3, events
                assert sum("preview: clear" in msg for msg in events) >= 4, events
                assert any("preview: protected" in msg for msg in events)
                assert any("467x542" in msg for msg in events), events
                assert not any("181,0 779x580" in msg for msg in events), "rearranged on empty frame"
                assert not any("overlay hidden" in msg or "failure" in msg for msg in events)
                print("OK", first["engine"], "one show, one initial fade")
                if movie:
                    apply(movie)
                    wait_for(lambda row: row.get("media") == "playing")
                    # Only the parked fixture owned by this test, with no
                    # activation on minimize or restore. Never touch the host.
                    user32 = ctypes.WinDLL("user32", use_last_error=True)
                    target = ctypes.c_void_p(hwnd)
                    owner = ctypes.c_ulong()
                    user32.GetWindowThreadProcessId(target, ctypes.byref(owner))
                    assert owner.value == doc.pid
                    assert user32.ShowWindowAsync(target, 7)  # SW_SHOWMINNOACTIVE
                    wait_for(lambda row: not row["visible"] and row.get("media") == "paused")
                    wait_for(lambda row: not row["attached"] and row.get("media") is None)
                    assert user32.IsIconic(target)
                    assert user32.ShowWindowAsync(target, 4)  # SW_SHOWNOACTIVATE
                    time.sleep(.3)
                    paint("a")
                    resumed = wait_for(lambda row: row["visible"] and row.get("media") == "playing")
                    assert resumed["stage"]["hwnd"] == hwnd
                    print("OK minimized pause, decoder release and restore", flush=True)
            finally:
                helper.stdin.close()
                helper.wait(timeout=10)
                doc.stdin.close()
                doc.wait(timeout=10)


if __name__ == "__main__":
    main()
