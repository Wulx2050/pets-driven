"""Exercise local media in the real two-WebView app, with both WebViews hidden.

TEST_APP points at the Windows build. The synthetic fixtures use ffmpeg only
during testing. No user profiles, desktop documents or real media are read.
"""

import json
import os
from pathlib import Path
import subprocess
import time

from desktop import command, launch, root, view
from programs import change, fixture, paper, wait


def patterns(folder):
    folder.mkdir(parents=True, exist_ok=True)
    still = folder / "竖幅 image.png"
    gif = folder / "动图.gif"
    webp = folder / "星河.webp"
    movie = folder / "短片 test.mp4"
    webm = folder / "预览.webm"
    for target, size, extra in [
        (still, "240x360", ["-frames:v", "1"]),
        (gif, "320x180", ["-c:v", "gif"]),
        (webp, "480x270", ["-c:v", "libwebp_anim", "-loop", "0"]),
        (movie, "640x360", ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart"]),
        (webm, "640x360", ["-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "6"]),
    ]:
        subprocess.run(
            ["ffmpeg", "-v", "error", "-nostdin", "-f", "lavfi", "-i",
             f"testsrc2=s={size}:r=15:d={5.6 if target == movie else 1.6}", "-an", "-threads", "2", *extra, str(target)],
            check=True, creationflags=subprocess.CREATE_NO_WINDOW,
        )
    return still, gif, webp, movie, webm


def choose(path):
    os.environ["PETS_DRIVEN_MEDIA_FIXTURE"] = str(path.resolve())


def editor(page):
    page.get_by_text("应用装扮", exact=True).click()
    page.wait_for_selector(".pr-editor")


def text(page, caption):
    return page.get_by_text(caption, exact=True).first


def save(page):
    text(page, "保存装扮").click()
    text(page, "已保存").wait_for()
    return view(page)["programs"][0]["design"]


def check_video(page, selector):
    page.wait_for_function(
        """sel => { const v = document.querySelector(sel);
        return v && v.videoWidth > 0 && v.currentTime > .06 && !v.paused &&
         v.muted && v.volume === 0 && v.loop; }""", arg=selector, timeout=6500,
    )


def run():
    os.environ.update(PETS_DRIVEN_PARK="1", PETS_DRIVEN_DIAGNOSTIC="1")
    work = root / "media" / str(time.time_ns())
    still, gif, webp, movie, webm = patterns(work / "inputs")
    choose(still)
    with launch(work=work) as (_, main, over, _):
        editor(main)
        main.screenshot(path=str(work / "entry.png"))
        main.get_by_label("选择背景素材").click()
        main.wait_for_selector(".pr-mock > .pr-media img")
        assert text(main, "完整显示").get_attribute("aria-pressed") == "true"
        text(main, "也用于开屏").click()
        main.wait_for_selector(".room-custom img")
        main.keyboard.press("Escape")
        main.locator(".room-custom").wait_for(state="detached")
        main.get_by_label("开屏时长").press("Home")
        first = save(main)
        assert first["openingSeconds"] == 2 and first["openingMedia"] == first["backgroundMedia"]
        change(main, "preview", id="codex")
        over.wait_for_selector(".room-custom img")
        over.locator(".room-custom").wait_for(state="detached", timeout=4000)
        assert still.name not in json.dumps(view(main), ensure_ascii=False)
        print("Passed: portrait fit, single-file reuse, skip, duration and private events.", flush=True)
    choose(gif)
    with launch(work=work) as (_, main, over, _):
        editor(main)
        assert view(main)["programs"][0]["design"] == first
        main.get_by_label("更换背景素材").click()
        text(main, gif.name).wait_for()
        text(main, "完整显示").click()
        modified = save(main)
        assert first["openingMedia"] == modified["openingMedia"]
        assert first["backgroundMedia"] != modified["backgroundMedia"]
        text(main, "也用于开屏").click()
        main.wait_for_function("() => document.querySelector('.room-custom img')?.naturalWidth === 320")
        main.keyboard.press("Escape")
        text(main, "取消").click()
        assert view(main)["programs"][0]["design"] == modified
        main.locator(".pr-choice select").first.select_option("antigravity")
        assert main.get_by_label("选择背景素材").count() == 1
        print("Passed: restart, GIF, discard, different layers and app isolation.", flush=True)
    choose(movie)
    with launch(work=work) as (_, main, over, _):
        editor(main)
        main.get_by_label("更换背景素材").click()
        check_video(main, ".pr-mock video")
        player = main.locator(".pr-mock video").element_handle()
        text(main, "完整显示").click()
        assert player.evaluate("v => v.isConnected && getComputedStyle(v).objectFit === 'contain'")
        text(main, "铺满").click()
        assert player.evaluate("v => v.isConnected && getComputedStyle(v).objectFit === 'cover'")
        main.screenshot(path=str(work / "video.png"))
        text(main, "也用于开屏").click()
        check_video(main, ".room-custom video")
        assert main.get_by_label("开屏时长").input_value() == "6"
        opening = main.locator(".room-custom video").element_handle()
        main.get_by_label("开屏时长").press("End")
        assert opening.evaluate("v => v.isConnected")
        text(main, "也用于背景").click()
        text(main, "也用于开屏").click()
        assert main.get_by_label("开屏时长").input_value() == "15"
        main.get_by_label("开屏时长").press("Home")
        main.keyboard.press("Escape")
        main.locator(".room-custom").wait_for(state="detached")
        both = save(main)
        assert both["openingMedia"] == both["backgroundMedia"]
        change(main, "preview", id="codex")
        check_video(over, ".room-custom video")
        command(main, "options", options={**view(main)["options"], "motion": False, "quiet": True})
        over.locator(".room-custom").wait_for(state="detached")
        main.wait_for_selector(".pr-mock .pr-media canvas")
        assert main.locator(".pr-mock video").count() == 0
        main.get_by_label("恢复内置开屏").click()
        only_bg = save(main)
        assert only_bg["backgroundMedia"] == both["backgroundMedia"] and "openingMedia" not in only_bg
        assert only_bg["pet"] == first["pet"]
        command(main, "options", options={**view(main)["options"], "motion": True, "quiet": False})
        print("Passed: MP4 on two surfaces, motion off, quiet and independent reset.", flush=True)
    movie.rename(movie.with_suffix(".moved"))
    bad = work / "inputs" / "invalid.mp4"
    bad.write_bytes(b"synthetic non-video test file")
    choose(bad)
    with launch(work=work) as (_, main, _, _):
        editor(main)
        main.wait_for_selector(".pr-thumbnail svg")
        main.wait_for_selector(".pr-mock .pr-wall")
        main.get_by_label("更换背景素材").click()
        main.get_by_text("文件内容和格式不符", exact=False).first.wait_for()
        assert view(main)["programs"][0]["design"] == only_bg
        main.get_by_label("恢复内置背景").click()
        assert "backgroundMedia" not in save(main)
        print("Passed: moved file, invalid bytes and recovery.", flush=True)
    choose(webp)
    with launch(work=work) as (_, main, over, _):
        editor(main)
        main.get_by_label("选择背景素材").click()
        main.wait_for_function("() => document.querySelector('.pr-mock .pr-media img')?.naturalWidth === 480")
        text(main, "也用于开屏").click()
        main.wait_for_selector(".room-custom img")
        main.keyboard.press("Escape")
        both = save(main)
        assert both["openingMedia"] == both["backgroundMedia"]
        change(main, "preview", id="codex")
        over.wait_for_function("() => document.querySelector('.room-custom img')?.naturalWidth === 480")
        print("Passed: animated WebP through the editor and saved launch.", flush=True)
    choose(webm)
    os.environ["PETS_DRIVEN_FIXTURE"] = str(fixture)
    with launch(work=work) as (_, main, over, _), paper() as win:
        editor(main)
        text(main, "添加应用").click()
        main.locator(".pr-choices button").first.click()
        main.get_by_label("选择背景素材").click()
        check_video(main, ".pr-mock video")
        text(main, "也用于开屏").click()
        check_video(main, ".room-custom video")
        main.keyboard.press("Escape")
        text(main, "保存装扮").click()
        win.stdin.write("light\n")
        win.stdin.flush()
        assert win.stdout.readline().strip() == "ok"
        state = wait(main, lambda s: s["programs"][-1]["attached"] == 1)
        assert state["programs"][-1]["builtin"] is None
        assert state["programs"][-1]["design"]["backgroundMedia"]["fit"] == "cover"
        assert not state["programs"][-1].get("mediaFallback")
        assert webm.name not in json.dumps(state, ensure_ascii=False)
        assert not over.locator(".room-custom").count()
        with paper():
            check_video(over, ".room-custom video")
            assert over.locator(".room-custom").get_attribute("data-compact") == "true"
            assert over.locator(".room-custom").get_attribute("data-application") == state["programs"][-1]["id"]
            pair = wait(main, lambda s: s["programs"][-1]["attached"] == 2)
            assert not pair["programs"][-1]["mediaFallback"]
            assert pair["total"] == 2 and len(pair["pets"]) == 1
        print("Passed: WebM background, automatic opening and two merged windows of a parked app.", flush=True)
    print("Media proof", work, flush=True)


if __name__ == "__main__":
    run()
