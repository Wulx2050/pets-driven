"""Opt-in WebView2 smoke test in isolated launch and log directories.

Both app windows stay hidden. Only the child receives a loopback inspector. The test never opens or
connects to a real harness. It writes synthetic events in the three native
storage formats. Set TEST_APP to test a staged executable.
"""

import contextlib
import ctypes
from ctypes import wintypes
import json
import os
import socket
import sqlite3
import subprocess
import time
from pathlib import Path

import zstandard as zstd
from playwright.sync_api import sync_playwright

target = Path(__file__).resolve().parents[2] / "target"
root = target / "windows-smoke"
root.mkdir(exist_ok=True, parents=True)
lab = root / "win-probe"
lab.mkdir(exist_ok=True)
exe = Path(os.environ.get("TEST_APP") or target / "release/pets-driven.exe").resolve()


def verify_hidden(pid):
    user = ctypes.WinDLL("user32")
    user.IsWindowVisible.argtypes = (wintypes.HWND,)
    user.GetWindowThreadProcessId.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.DWORD))
    user.GetWindowRect.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.RECT))
    user.GetClassNameW.argtypes = (wintypes.HWND, wintypes.LPWSTR, ctypes.c_int)
    visible = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def check(hwnd, _):
        owner = wintypes.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid and user.IsWindowVisible(hwnd):
            rect = wintypes.RECT()
            user.GetWindowRect(hwnd, ctypes.byref(rect))
            name = ctypes.create_unicode_buffer(150)
            user.GetClassNameW(hwnd, name, len(name))
            # Tao uses a layered, non-interactive message target with WS_VISIBLE
            # for its internal resize events. It never paints an app surface.
            if name.value == "Tao Thread Event Target":
                return True
            if rect.right > rect.left and rect.bottom > rect.top:
                visible.append((name.value, rect.right - rect.left, rect.bottom - rect.top))
        return True

    user.EnumWindows(check, 0)
    assert not visible, ("Expected hidden host and overlay", visible)


def prepare(home):
    for name in [
        "codex/sessions/2026/12/26",
        "dsh/sessions/same/a",
        "dsh/sessions/same/b",
        "gemini/antigravity",
    ]:
        (home / name).mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(home / "gemini/antigravity/conversation_summaries.db")
    conn.execute(
        "CREATE TABLE IF NOT EXISTS conversation_summaries(conversation_id,last_modified_time,status,not_fully_idle,killed,nesting_depth,parent_conversation_id)"
    )
    conn.commit()
    conn.close()


def command(page, op, **kv):
    return page.evaluate(
        '(arg)=>window.__TAURI_INTERNALS__.invoke("harness_control",{action:arg})',
        {"type": op, **kv},
    )


def invoke(page, op):
    return page.evaluate("(arg)=>window.__TAURI_INTERNALS__.invoke(arg)", op)


def view(page):
    return invoke(page, "harness_snapshot")


@contextlib.contextmanager
def launch(*, production_tray=False, work=None, arguments=()):
    if not production_tray and b"PETS_DRIVEN_OFFSCREEN" not in exe.read_bytes():
        raise RuntimeError("Rebuild the host with hidden smoke test support first.")
    work = work or lab / str(time.time_ns())
    prepare(work)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    env = {
        **os.environ,
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": (
            f"--remote-debugging-port={port} --remote-debugging-address=127.0.0.1 "
            "--disable-background-timer-throttling --disable-renderer-backgrounding "
            "--disable-backgrounding-occluded-windows --disable-features=CalculateNativeWinOcclusion"
        ),
        "WEBVIEW2_USER_DATA_FOLDER": str(work / "webview"),
        "PETS_DRIVEN_LAB": "1",
        "PETS_DRIVEN_OFFSCREEN": "1",
    }
    env.pop("PETS_DRIVEN_LIVE", None)
    if production_tray:
        env.pop("PETS_DRIVEN_LAB")
        env.pop("PETS_DRIVEN_OFFSCREEN")
        env["WEBVIEW2_USER_DATA_FOLDER"] = str(lab / "webview-tray")
    Path(env["WEBVIEW2_USER_DATA_FOLDER"]).mkdir(exist_ok=True)
    env.update(
        CODEX_HOME=str(work / "codex"),
        DSH_HOME=str(work / "dsh"),
        GEMINI_HOME=str(work / "gemini"),
        PETDEX_HOME=str(work / "petdex"),
    )
    log = (lab / "stderr.log").open("wb")
    proc = subprocess.Popen(
        [str(exe), "--tray"] if production_tray else [str(exe), *arguments],
        cwd=exe.parent,
        env=env,
        stdout=log,
        stderr=log,
        creationflags=0x08000000,
    )
    main = None
    try:
        with sync_playwright() as pl:
            try:
                deadline = time.monotonic() + 21
                while time.monotonic() < deadline:
                    if proc.poll() is not None:
                        raise RuntimeError(("app exited", proc.returncode))
                    try:
                        with socket.create_connection(("127.0.0.1", port), 0.4):
                            break
                    except OSError:
                        time.sleep(0.15)
                browser = pl.chromium.connect_over_cdp(
                    "http://127.0.0.1:" + str(port), timeout=8000
                )
                overlay = None
                while time.monotonic() < deadline:
                    for c in browser.contexts:
                        for page in c.pages:
                            if "pet-window.html" in page.url:
                                overlay = page
                            elif "tauri.localhost" in page.url:
                                main = page
                    if main and overlay:
                        break
                    if browser.contexts and browser.contexts[0].pages:
                        browser.contexts[0].pages[0].wait_for_timeout(200)
                    else:
                        time.sleep(0.2)
                print(
                    "pages",
                    [[p.url for p in c.pages] for c in browser.contexts],
                    flush=True,
                )
                assert main and overlay
                errors = []
                for p in [main, overlay]:
                    p.on("pageerror", lambda e: errors.append(str(e)[:240]))
                    p.set_default_timeout(6000)
                main.wait_for_selector(".hh-brand", state="attached")
                overlay.wait_for_selector(".room-stage")
                print(
                    "dimensions",
                    overlay.evaluate("[innerWidth,innerHeight,devicePixelRatio]"),
                    flush=True,
                )
                if not production_tray:
                    verify_hidden(proc.pid)
                yield proc, main, overlay, work
                if not production_tray:
                    verify_hidden(proc.pid)
                assert not errors, errors[:3]
            finally:
                if main:
                    try:
                        command(main, "quit")
                    except Exception:
                        pass
    finally:
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.terminate()
            proc.wait(timeout=7)
        log.close()


def event(work, provider, id, kind):
    if provider == "codex":
        path = work / ("codex/sessions/2026/12/26/rollout-" + id + ".jsonl")
        with path.open("a", encoding="utf8") as f:
            if not f.tell():
                f.write(
                    json.dumps(
                        {
                            "type": "session_meta",
                            "payload": {"id": id, "cwd": "G:/same", "source": "vscode"},
                        }
                    )
                    + "\n"
                )
            f.write(json.dumps({"type": "event_msg", "payload": {"type": kind}}) + "\n")
    elif provider == "deepseek":
        path = work / ("dsh/sessions/same/" + id + "/session.v4.jsonl.zstd")
        with path.open("ab") as f:

            def frame(x):
                f.write(zstd.ZstdCompressor().compress((json.dumps(x) + "\n").encode()))

            if not f.tell():
                frame(
                    {
                        "type": "session",
                        "version": 4,
                        "id": id,
                        "cwd": "G:/same",
                        "delegationDepth": 0,
                    }
                )
            frame({"type": kind, "seq": 1, "data": {"reason": {"kind": "completed"}}})
    else:
        conn = sqlite3.connect(work / "gemini/antigravity/conversation_summaries.db")
        conn.execute(
            "delete from conversation_summaries where conversation_id=?", (id,)
        )
        conn.execute(
            "insert into conversation_summaries values(?,?,?,?,0,0,null)",
            (id, str(time.time()), kind, int(kind == "RUNNING")),
        )
        conn.commit()
        conn.close()


if __name__ == "__main__":
    with launch() as (proc, main, over, work):
        print("view", view(main), flush=True)
        command(main, "ensemble")
        over.wait_for_selector(".room-actor")
        main.wait_for_timeout(1100)
        main.screenshot(path=str(root / "native-home.png"))
        over.screenshot(path=str(root / "native-pets.png"), omit_background=True)
        print("actors", over.locator(".room-actor").count(), flush=True)
        command(main, "play", mode="ball")
        over.wait_for_selector(".room-prop.ball")
        command(main, "splash", provider="deepseek")
        over.wait_for_selector(".room-splash:visible")
        assert over.locator(".room-splash").get_attribute("data-scene") == "deepseek"
        main.wait_for_timeout(1070)
        over.screenshot(path=str(root / "native-opening.png"))
        main.wait_for_timeout(2000)
        command(main, "play", mode="tag")
        main.wait_for_timeout(950)
        command(main, "clearPreviews")
        command(main, "options", options={**view(main)["options"], "splash": False})
        for k, kind in [
            ("codex", "task_started"),
            ("deepseek", "turn/start"),
            ("antigravity", "RUNNING"),
        ]:
            event(work, k, "a", kind)
            event(work, k, "b", kind)
        main.wait_for_timeout(1900)
        s = view(main)
        print(
            "live",
            [(q["provider"], q["number"], q["phase"]) for q in s["pets"]],
            flush=True,
        )
        assert s["total"] == s["live"] == 6 and len(s["pets"]) == 3, s
        assert all(q["count"] == 2 for q in s["pets"])
        assert over.locator(".room-actor").count() == 3
        over.screenshot(path=str(root / "native-folded.png"), omit_background=True)
        main.get_by_text("偏好设置", exact=True).click()
        main.get_by_text("分别设置", exact=True).click()
        main.get_by_label("猫猫显示上限加一", exact=True).click()
        over.wait_for_function("document.querySelectorAll('.room-actor').length===4")
        typed = view(main)
        assert typed["total"] == 6 and typed["options"]["limits"]["byType"] == {"antigravity": 2}
        assert sum(p["provider"] == "antigravity" for p in typed["pets"]) == 2
        main.screenshot(path=str(root / "native-limits.png"))
        main.get_by_text("每类只留一只", exact=True).click()
        over.wait_for_function("document.querySelectorAll('.room-actor').length===3")
        assert view(main)["options"]["limits"] == s["options"]["limits"]
        main.get_by_text("共居室", exact=True).first.click()
        print("Passed: individual cap and return to a single pet per type via the settings UI.", flush=True)
        limits = {**s["options"]["limits"], "uniform": 2}
        command(main, "options", options={**s["options"], "limits": limits})
        s = view(main)
        assert len(s["pets"]) == 6 and all(q["phase"] == "thinking" for q in s["pets"])
        for k, kind in [
            ("codex", "task_complete"),
            ("deepseek", "turn/end"),
            ("antigravity", "CASCADE_RUN_STATUS_IDLE"),
        ]:
            event(work, k, "a", kind)
        main.wait_for_timeout(1450)
        s = view(main)
        print(
            "transition",
            [(q["provider"], q["number"], q["phase"]) for q in s["pets"]],
            flush=True,
        )
        assert len([q for q in s["pets"] if q["phase"] == "done"]) == 3
        assert over.locator(".room-badge:visible").count() == 6
        assert over.locator(".room-speech:visible").count() <= 1
        for step in range(16):
            issues = over.evaluate(
                """()=>{const boxes=[...document.querySelectorAll('.room-badge:not([hidden]),.room-speech:not([hidden])')].map(el=>el.getBoundingClientRect());
   return boxes.filter((box,i)=>box.bottom>innerHeight+1||box.left<0||box.right>innerWidth+1||boxes.slice(i+1).some(b=>b.right>box.left&&b.left<box.right&&b.bottom>box.top&&b.top<box.bottom)).length}"""
            )
            assert issues == 0, ("overlapping labels", issues)
            if step == 2:
                over.screenshot(path=str(root / "native-six.png"), omit_background=True)
            over.wait_for_timeout(55)
        command(main, "options", options={**view(main)["options"], "pets": False})
        over.wait_for_selector(".room-field", state="hidden")
        command(
            main,
            "options",
            options={**view(main)["options"], "monitor": False, "pets": True},
        )
        over.wait_for_selector(".room-actor", state="detached")
        assert not view(main)["pets"]
        command(main, "ensemble")
        over.wait_for_selector(".room-badge:visible")
        main.wait_for_timeout(650)
        command(main, "play", mode="gather")
        main.wait_for_timeout(400)
        command(main, "play", mode="dance")
        main.wait_for_timeout(1650)
        dancing = over.locator(".room-badge:visible").all_text_contents()
        assert len(dancing) == 3 and all("律动" in t for t in dancing), (
            dancing, over.locator(".room-speech:visible").all_text_contents()
        )
        command(main, "options", options={**view(main)["options"], "motion": False})
        over.wait_for_timeout(850)
        actor = over.locator(".room-actor").first
        rect = actor.bounding_box()
        x, y = rect["x"] + rect["width"] / 2, rect["y"] + rect["height"] - 105
        over.mouse.click(x, y)
        over.wait_for_selector(".room-speech:visible")
        over.mouse.click(x, y, button="right")
        over.wait_for_selector(".room-menu:visible")
        over.keyboard.press("Escape")
        over.wait_for_selector(".room-menu", state="hidden")
        over.mouse.move(x, y)
        over.mouse.down()
        for i in range(1, 13):
            over.mouse.move(x - i * 18, y - i * 14)
            over.wait_for_timeout(45)
        # Check both axes before release, then remove the grabbed resident
        # while its pointer is still depressed. The other two must stay live.
        after = actor.bounding_box()
        assert after["x"] < rect["x"] - 135 and after["y"] < rect["y"] - 95, (
            rect,
            after,
        )
        grabbed = actor.get_attribute("data-id")
        source = next(q["sourceId"] for q in view(main)["pets"] if q["id"] == grabbed)
        command(main, "dismiss", id=source)
        over.wait_for_selector(f'.room-actor[data-id="{grabbed}"]', state="detached")
        over.mouse.move(x - 255, y - 190)
        over.mouse.up()
        over.wait_for_timeout(250)
        assert over.locator(".room-actor").count() == 2
        assert over.locator(".room-stage").evaluate(
            'e => e.style.cursor !== "grabbing"'
        )
        # Verify a normal release on the replacement pet as well.
        rect = actor.bounding_box()
        x, y = rect["x"] + rect["width"] / 2, rect["y"] + rect["height"] - 105
        over.mouse.move(x, y)
        over.mouse.down()
        for i in range(1, 10):
            over.mouse.move(x + i * 10, y - i * 19)
            over.wait_for_timeout(40)
        assert actor.bounding_box()["y"] < rect["y"] - 90
        over.mouse.up()
        over.wait_for_timeout(450)
        assert over.locator(".room-stage").evaluate(
            'e => e.style.cursor !== "grabbing"'
        )
        placed = actor.get_attribute("data-id")
        pinned = actor.bounding_box()
        opts = view(main)["options"]
        assert placed in opts["positions"], opts
        command(main, "options", options={**opts, "motion": True})
        main.wait_for_timeout(1500)
        current = actor.bounding_box()
        for axis in ("x", "y"):
            assert abs(current[axis] - pinned[axis]) < 1, (current, pinned)
        command(main, "options", options={**view(main)["options"], "quiet": True})
        over.wait_for_timeout(400)
        assert over.locator(".room-speech:visible").count() == 0
        main.wait_for_selector(".hh-observatory.ready", state="attached")
        command(main, "play", mode="relay")
        spark = over.locator(".room-star")
        spark.wait_for(state="visible")
        assert placed in spark.get_attribute("data-partners").split()
        a = spark.bounding_box()
        over.wait_for_timeout(660)
        b = spark.bounding_box()
        assert abs(b["x"] - a["x"]) + abs(b["y"] - a["y"]) > 15
        over.screenshot(path=str(root / "native-relay.png"), omit_background=True)
        over.keyboard.press("Escape")
        spark.wait_for(state="hidden")
        current = actor.bounding_box()
        assert all(abs(current[k]-pinned[k])<1 for k in ("x", "y"))
        command(main, "options", options={**view(main)["options"], "quiet": False})
        print("Passed: animation, six sessions, folding, transitions, visibility, rhythm, menu, drag, manual star relay, quiet mode and pin.", flush=True)

    # A second process must read the same preferences without accessing real user state.
    with launch(work=work) as (proc, main, over, work):
        restored = view(main)["options"]
        assert restored["positions"] == opts["positions"]
        assert restored["limits"] == limits
        command(main, "ensemble")
        a = over.locator(f'.room-actor[data-id="{placed}"]')
        over.wait_for_selector(".room-badge:visible")
        over.wait_for_timeout(800)
        for axis in ("x", "y"):
            assert abs(a.bounding_box()[axis] - pinned[axis]) < 1
        command(main, "resetPositions")
        assert view(main)["options"]["positions"] == {}
        over.wait_for_timeout(1300)
        assert a.bounding_box()["y"] > pinned["y"] + 60
        print("Passed: independent process restart, saved pins, limits and reset.", flush=True)
