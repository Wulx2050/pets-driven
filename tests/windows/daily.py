"""Check natural activity, model clips and the small local memory book in hidden WebViews."""

from pathlib import Path
import hashlib
import json
import time

from desktop import command, launch, root, verify_hidden, view


def verify_embedded(page):
    distribution = Path(__file__).resolve().parents[2] / "apps/desktop/dist"
    files = sorted(p for p in (distribution / "portraits").rglob("*") if p.is_file())
    files.append(distribution / "purism/purismcore.js")
    expected = {
        f.relative_to(distribution).as_posix(): hashlib.sha256(f.read_bytes()).hexdigest()
        for f in files
    }
    assert sum(name.endswith(".moc3") for name in expected) == 3
    assert sum(name.endswith(".motion3.json") for name in expected) == 36
    for role in ("codex", "antigravity", "deepseek"):
        for track in ("walk", "walk-right", "run", "run-right", "play", "rest"):
            assert f"portraits/movement/{role}-{track}.png" in expected
    got = page.evaluate("""async names => {
        const result = {};
        for (const name of names) {
            const response = await fetch('/' + name);
            const digest = await crypto.subtle.digest("SHA-256", await response.arrayBuffer());
            result[name] = Array.from(new Uint8Array(digest), n=>n.toString(16).padStart(2,"0")).join("");
        }
        return result;
    }""", list(expected))
    assert got == expected, [name for name in expected if got.get(name) != expected[name]]
    print("Embedded resources verified against staged originals", len(expected), flush=True)


def entries(page):
    return page.evaluate('JSON.parse(localStorage.getItem("home.moments.v1") || "[]")')


def open_daily(main):
    main.locator(".hh-side nav button").filter(has_text="她们的日常").click()
    main.wait_for_selector('.dm-cinema canvas[data-state=ready][data-render^="moc3"]', timeout=10000)


def pause(main, t):
    pause_button = main.locator(".dm-bar [aria-label='暂停']")
    if pause_button.count():
        pause_button.click()
    main.locator(".dm-bar input").evaluate("""(el, v) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(v))
        el.dispatchEvent(new Event("input", {bubbles: true}))
    }""", t)
    main.wait_for_timeout(200)


def run():
    with launch() as (proc, main, overlay, work):
        verify_embedded(overlay)
        assert not entries(main)
        command(main, "ensemble")
        opts = view(main)
        slots = [x["id"] for x in opts["pets"]]
        assert len(slots) == 3
        positions = {
            key: {"screen": 0, "x": 5000 + (i - 1) * 1360, "y": 5230}
            for i, key in enumerate(slots)
        }
        command(main, "options", options={**opts["options"], "size": 242, "positions": positions})
        overlay.wait_for_timeout(1200)
        print("Desktop", slots, overlay.evaluate("""()=>[document.visibilityState,Array.from(document.querySelectorAll('.room-art'),a=>[a.width,a.dataset.render]), document.querySelector(".room-field").innerText.slice(0,160)]"""), flush=True)
        overlay.wait_for_function("""document.querySelectorAll('.room-art[data-render^="moc3"]').length===3""",polling=150,timeout=15000)
        # After this point there are no commands to the desktop. The replay
        # webview is independent. The desktop chooses the action and its cast.
        open_daily(main)
        assert main.locator(".dm-picks button").count() == 20
        pause(main, 3.4)
        main.screenshot(path=str(root / "daily-trio.png"))
        main.get_by_text("桌面回忆", exact=False).first.click()
        deadline = time.monotonic() + 65
        seen = {}
        poses = set()
        xs = {}
        while time.monotonic() < deadline:
            activity, actors = overlay.evaluate("""()=>[
              document.querySelector(".room-field").dataset.activity,
              Array.from(document.querySelectorAll(".room-actor"), a => [
                 a.dataset.id, a.getBoundingClientRect().left, a.querySelector("canvas").dataset.render
              ])]""")
            if activity == "round":
                for key, x, body in actors:
                    poses.add(body)
                    xs.setdefault(key, []).append(x)
            if activity and activity not in seen:
                seen[activity] = time.monotonic()
                print("Without input", activity, flush=True)
            if len(entries(main)) >= 2:
                break
            main.wait_for_timeout(220)
        data = entries(main)
        assert len(data) >= 2, (entries(overlay), data, seen)
        assert data == entries(overlay)
        assert data[-1]["action"] == "round", data
        assert {"cel-walk", "cel-play", "cel-run", "cel-rest"} <= poses, poses
        assert len(xs) == 3 and all(max(positions) - min(positions) > 70 for positions in xs.values()), xs
        print("Unattended travel in CSS pixels", {
            key: round(max(path) - min(path)) for key, path in xs.items()
        }, sorted(poses), flush=True)
        assert any(x["action"] == "hobby" for x in data), data
        assert all(sorted(x) == ["action", "actors", "at", "seats"] for x in data)
        assert len(json.dumps(data)) < 1250
        assert view(main)["options"]["positions"] == positions
        assert main.locator(".dm-picks button").count() == len(data)
        main.locator(".dm-picks button").first.click()
        main.wait_for_selector(".dm-cinema canvas[data-state=ready]")
        pause(main, 7.27)
        main.screenshot(path=str(root / "daily-memory.png"))
        print("Shared local book, complete unattended scenes and anchors passed.", flush=True)
        main.locator(".dm-privacy [role=switch]").click()
        overlay.wait_for_function('localStorage.getItem("home.moments.disabled")==="1"')
        main.get_by_text("基础动作", exact=True).click()
        for i in range(3):
            main.locator(".dm-who button").nth(i).click()
            assert main.locator(".dm-picks button").count() == 16
            for n, (when, expected) in enumerate(((0.88, "walk"), (0.93, "run"), (2.2, "rest"), (6, "rest"))):
                button = main.locator(".dm-picks button").nth(n)
                button.click()
                main.wait_for_selector(".dm-cinema canvas[data-state=ready]")
                pause(main, when)
                canvas = main.locator(".dm-cinema canvas")
                assert canvas.get_attribute("data-render") == "cel-" + expected, (i, n, expected)
                if n == 3:
                    canvas.screenshot(path=str(root / f"daily-rest-{i}.png"))
            for n in range(4, 16):
                button = main.locator(".dm-picks button").nth(n)
                button.click()
                main.wait_for_selector('.dm-cinema canvas[data-state=ready][data-render^="moc3"]')
                assert button.get_attribute("aria-pressed") == "true"
                assert float(main.locator(".dm-bar input").get_attribute("max")) > 1
        main.locator(".dm-picks button").nth(3).click()
        main.wait_for_selector(".dm-cinema canvas[data-state=ready]")
        main.get_by_text("近景", exact=True).click()
        pause(main, 4.18)
        main.screenshot(path=str(root / "daily-nap.png"))
        main.get_by_label("放大画面").click()
        main.wait_for_selector(".dm-large")
        main.keyboard.press("Escape")
        assert main.locator(".dm-large").count() == 0
        print("All 36 model clips, 12 full-body sequences, close-up, seek, pause and Escape passed.", flush=True)
        assert entries(main) == data
        verify_hidden(proc.pid)
    with launch(work=work) as (proc, main, overlay, work):
        assert entries(main) == data
        open_daily(main)
        main.locator(".dm-tabs button").last.click()
        assert main.locator(".dm-privacy [role=switch]").get_attribute("aria-checked") == "false"
        main.get_by_text("清空", exact=True).click()
        main.get_by_text("确认清空", exact=True).click()
        assert entries(main) == []
        verify_hidden(proc.pid)
        print("Restart, recording toggle and clear passed.", flush=True)


if __name__ == "__main__":
    run()
