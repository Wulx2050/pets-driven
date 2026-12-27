"""Exercise the packaged WebViews without activating a window or playing sound.

The UI path uses two real session files for one directory. No interactive client
is foreground in the sandbox, so the menu must decline the invitation. Exercise
the resulting UI separately with measured pane coordinates on the same bus as
the native supervisor. Native ownership and clipping have separate Rust tests.
"""
from desktop import command, event, launch, root, verify_hidden, view


def emit(page, event_name, payload):
    page.evaluate(
        '(args) => window.__TAURI_INTERNALS__.invoke("plugin:event|emit",args)',
        {"event": event_name, "payload": payload},
    )


def button(page, label):
    return page.get_by_role("button", name=label, exact=True)


def play(page):
    page.wait_for_selector('.vn-stage[data-ready="true"]')
    stage = page.locator(".vn-stage")
    assert button(page, "开启舞曲声音").get_attribute("aria-pressed") == "false"
    button(page, "隐藏对白").click()
    assert not page.locator(".vn-speech").is_visible()
    button(page, "显示对白").click()
    text = page.locator(".vn-words").inner_text()
    lines = set()
    for _ in range(4):
        lines.add(stage.locator(".vn-words").inner_text())
        stage.locator(".vn-reply").click()
    assert len(lines) == 4 and text == stage.locator(".vn-words").inner_text()
    assert not stage.locator("cite").count()
    page.locator(".vn-secret").click()
    assert text != page.locator(".vn-words").inner_text()
    button(page, "一起跳舞").click()
    page.wait_for_selector('.vn-stage[data-act="dance"] canvas[data-render="cel-play"]')
    assert stage.locator(".vn-speech").is_hidden()
    button(page, "回到选择").click()
    collect(page)
    assert stage.locator(".vn-words").inner_text() != text


def collect(page):
    stage = page.locator(".vn-stage")
    button(page, "接星星").click()
    for i in range(1, 6):
        star = button(page, f"接住第{i}颗星")
        star.wait_for()
        star.click()
    assert stage.get_attribute("data-act") == "wish"
    assert button(page, "再玩一次").is_visible()


if __name__ == "__main__":
    with launch() as (proc, main, overlay, work):
        verify_hidden(proc.pid)
        command(main, "options", options={**view(main)["options"], "splash": False, "motion": False})
        for ticket in ("one", "two"):
            event(work, "codex", ticket, "task_started")
        overlay.wait_for_selector(".room-actor")
        overlay.wait_for_timeout(850)
        slot = view(main)["pets"][0]
        assert slot["appId"] == "codex" and slot["count"] == 2, slot
        rect = overlay.locator(".room-actor").bounding_box()
        overlay.mouse.click(
            rect["x"] + rect["width"] / 2,
            rect["y"] + rect["height"] - 105,
            button="right",
        )
        button(overlay, "窗内小剧场").click()
        overlay.wait_for_selector(".room-speech:visible")
        assert not overlay.locator(".vn-stage").count()
        print("Merged pet declined a background-only invitation", flush=True)
        command(main, "options", options={**view(main)["options"], "motion": True})
        main.get_by_text("应用装扮", exact=True).click()
        # Exercise real MP3 playback in a muted element. The default must not
        # even allocate audio until a listener explicitly requests it.
        main.evaluate("""() => {
          const Sound = window.Audio;
          window.Audio = class extends Sound {
            constructor(url) {
              super(url);
              this.muted = true;
              window.music = this;
            }
          };
        }""")
        button(main, "小剧场").click()
        play(main)
        assert main.evaluate("!window.music")
        button(main, "开启舞曲声音").click()
        button(main, "三人合舞").click()
        main.wait_for_selector('.vn-stage[data-act="trio"]')
        main.wait_for_function("window.music && !music.paused && music.currentTime > .18")
        assert main.evaluate("music.muted && music.duration > 15 && music.duration < 17")
        main.wait_for_timeout(2960)
        main.locator(".vn-stage").screenshot(path=str(root / "interlude-duet.png"))
        main.keyboard.press("Escape")
        main.wait_for_selector(".vn-stage", state="detached")
        main.wait_for_function("music.paused")
        main.wait_for_selector(".pr-pet canvas")
        print("Settings preview, dialogue, dance, game and exit passed", flush=True)
        button(main, "浅色示例").click()
        main.get_by_title("Gemini 娘", exact=True).click()
        button(main, "仅对话").click()
        button(main, "保存装扮").click()
        main.wait_for_selector('.pr-paper[data-theme-role="antigravity"]:not(.pr-themed)')
        main.wait_for_function("""async () => {
          const view = await window.__TAURI_INTERNALS__.invoke("harness_snapshot");
          const d = view.programs.find(p => p.id === "codex").design;
          return d.chatOnly && d.background.role === "antigravity" && d.pet.role === "codex";
        }""")
        button(main, "小剧场").click()
        main.wait_for_selector('.vn-stage[data-role="antigravity"][data-ready="true"]')
        collect(main)
        button(main, "送给桌宠").click()
        main.wait_for_selector(".pr-gift:visible")
        assert not overlay.locator(".room-star:visible").count()
        main.wait_for_selector(".pr-gift:visible", state="hidden", timeout=6000)
        button(main, "整窗主题").click()
        main.wait_for_selector(".pr-paper.pr-themed")
        print("Per-application role and conversation-only preview passed", flush=True)
        w, h = overlay.evaluate("[innerWidth,innerHeight]")
        bounds = {"x": 126, "y": 36, "width": min(w - 208, 669), "height": min(h - 78, 982)}
        assert bounds["width"] >= 312 and bounds["height"] >= 260
        for role in ("codex", "deepseek", "antigravity"):
            emit(overlay, "harness-interlude", {"bounds": bounds, "role": role, "pet": slot["id"]})
            stage = overlay.locator(".vn-stage")
            stage.wait_for()
            assert stage.get_attribute("data-role") == role
            assert stage.bounding_box() == bounds
            assert overlay.locator(".room-field").is_hidden()
            overlay.wait_for_selector('.vn-stage[data-ready="true"]')
            overlay.wait_for_timeout(1570)
            stage.screenshot(path=str(root / f"interlude-{role}.png"))
            play(overlay)
            if role == "codex":
                overlay.wait_for_timeout(850)
                stage.screenshot(path=str(root / "interlude-wish.png"))
                button(overlay, "送给桌宠").click()
                overlay.wait_for_selector('.vn-stage[data-act="gift"]')
                emit(overlay, "harness-pointer", [400, 245, True])
                emit(overlay, "harness-pointer", [400, 245, False])
                overlay.wait_for_timeout(1000)
                assert not overlay.locator(".room-star:visible").count()
            elif role == "deepseek":
                button(overlay, "三人合舞").click()
                overlay.wait_for_selector('.vn-stage[data-act="trio"]')
                overlay.wait_for_timeout(3190)
                stage.screenshot(path=str(root / "interlude-trio.png"))
                emit(overlay, "harness-interlude", None)
            else:
                button(overlay, "送给桌宠").click()
                star = overlay.locator(".room-star:visible")
                star.wait_for()
                assert star.get_attribute("data-partners").split()[0] == slot["id"]
                star.wait_for(state="hidden", timeout=6200)
            stage.wait_for(state="detached")
            overlay.wait_for_selector(".room-actor:visible")
            print(role, "pane bounds, game and handoff passed", flush=True)
        command(main, "options", options={**view(main)["options"], "motion": False})
        button(main, "小剧场").click()
        button(main, "舞步分解").click()
        for i in range(1, 12):
            button(main, ("下一拍" if i < 11 else "谢幕") + f" · {i} / 11").click()
        main.wait_for_selector('.vn-stage[data-act="bow"]')
        assert main.evaluate("music.paused")
        collect(main)
        assert not button(main, "送给桌宠").count()
        print("Reduced motion advances manually through the final bow", flush=True)
        verify_hidden(proc.pid)
