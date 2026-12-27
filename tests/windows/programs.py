"""Run a real desktop application and the packaged host outside the user's workspace.

Build the WinForms test app as PaperDemo first. The only visible HWND in this
test is positioned beyond all displays without activation. No screenshots
of other windows or real documents are used.
"""

import base64
import contextlib
import ctypes
from ctypes import wintypes
import json
import os
import subprocess
import time

from desktop import launch, command, view, root, target, verify_hidden

fixture = (target / "office" / "PaperDemo.exe").resolve()


@contextlib.contextmanager
def paper():
    assert fixture.is_file()
    with subprocess.Popen(
        [str(fixture)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        text=True, encoding="utf8", env={**os.environ, "PETS_DRIVEN_PARK": "1"},
        creationflags=0x08000000,
    ) as proc:
        try:
            received = proc.stdout.readline().strip()
            assert received.isdigit(), received
            handle = int(received)
            user = ctypes.WinDLL("user32")
            rect = wintypes.RECT()
            user.GetWindowRect.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.RECT))
            assert user.GetWindowRect(handle, ctypes.byref(rect))
            assert rect.left >= user.GetSystemMetrics(76) + user.GetSystemMetrics(78)
            print("Non-activating program outside displays",rect.right-rect.left,rect.bottom-rect.top,flush=True)
            yield proc
        finally:
            if proc.poll() is None:
                proc.stdin.close()
                try:
                    proc.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    proc.terminate()
                    proc.wait(timeout=5)


def wait(main, predicate, seconds=10):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        snap = view(main)
        if predicate(snap):
            return snap
        main.wait_for_timeout(120)
    raise AssertionError((snap["programs"][-1],snap["backdropState"],snap["total"]))


def change(main, kind, **fields):
    return main.evaluate("change => window.__TAURI_INTERNALS__.invoke('program_change',{change})",{"type":kind,**fields})


def sample_sheets(main, work):
    # Exercise both atlas formats without touching a personal Petdex library.
    # The cells originate from the same local portrait as the companion.
    for rows, ext in [(9, "png"), (11, "webp")]:
        data = main.evaluate("""async ([rows, format]) => {
            const src = new Image();
            src.src = '/portraits/codex.png';
            await src.decode();
            const el = document.createElement('canvas');
            const w = 96, h = 104;
            el.width = 8 * w; el.height = rows * h;
            const c = el.getContext('2d');
            for(let y=0;y<rows;y++)
                for(let x=0;x<8;x++) {
                    const cw=(h-6)*src.width/src.height;
                    c.drawImage(src, x*w+(w-cw)/2,y*h+1+x%3,cw,h-6);
                }
            return el.toDataURL('image/'+format).split(',')[1]
        }""", [rows, ext])
        folder = work / "petdex" / "pets" / f"guest-{rows}"
        folder.mkdir(exist_ok=True, parents=True)
        name = f"sheet.{ext}"
        (folder / name).write_bytes(base64.b64decode(data))
        (folder / "pet.json").write_text(json.dumps({
            "name": f"atlas {rows}", "grid": {"cols": 8, "rows": rows}, "spritesheetPath": name,
        }), encoding="utf-8")


def guest_routes(main, over, cmd, style):
    for rows in (9, 11):
        key = f"petdex:guest-{rows}"
        change(main, "save", **cmd, design={**style, "guest": key})
        state = wait(main, lambda s: len(s["pets"]) == 1 and s["pets"][0]["pack"] == key)
        slot = state["pets"][0]
        assert slot["provider"] is None and slot["appId"] == cmd["id"]
        assert state["programs"][-1]["design"]["background"] == style["background"]
        assert state["programs"][-1]["design"]["opening"] == style["opening"]
        over.wait_for_function("""key=>{
            const el = document.querySelector('.room-actor');
            if(!el || !el.dataset.id.startsWith(key)) return false;
            const c=el.querySelector('canvas');
            const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
            return d.some((v,i)=>i%4===3 && v>100);
        }""", arg=key, polling=150)
    change(main, "save", **cmd, design=style)
    over.wait_for_selector('.room-art[data-render^="moc3"]')
    print("Passed: independent 8x9 PNG and 8x11 WebP guest packs.", flush=True)


def register(main):
    main.get_by_text("应用装扮",exact=True).click()
    main.get_by_text("添加应用",exact=True).click()
    main.wait_for_selector(".pr-choices button")
    assert main.locator(".pr-choices button").count() == 1
    main.locator(".pr-choices button").click()
    main.get_by_label("显示名称").fill("星光笔记")
    main.get_by_text("开屏",exact=True).first.click()
    main.locator(".pr-portraits button").nth(1).click()
    main.get_by_text("背景",exact=True).first.click()
    main.locator(".pr-portraits button").nth(2).click()
    main.get_by_text("靠右",exact=True).click()
    main.wait_for_timeout(550)
    main.screenshot(path=str(root / "program-editor.png"))
    main.get_by_text("保存装扮",exact=True).click()
    snap = wait(main,lambda s:len(s["programs"])==4 and s["total"]==1)
    p=snap["programs"][-1]
    print("Registered editor",p["name"],p["design"],flush=True)
    assert p["name"] == "星光笔记" and p["windows"]==1
    assert p["design"]["pet"]["role"]=="codex"
    assert p["design"]["opening"]["role"]=="antigravity"
    assert p["design"]["background"]["role"]=="deepseek"
    assert snap["pets"][0]["kind"]=="application" and snap["pets"][0]["appId"]==p["id"]
    assert "Private test document" not in json.dumps(snap)
    return p


def link_args(link):
    # Read the finished Shell link using the operating system's own parser.
    # Never ask the Shell to execute the target or open a desktop dialog.
    assert link.is_file() and link.stat().st_size > 76
    result = subprocess.run([str(fixture)], stdin=subprocess.DEVNULL,
                            capture_output=True, check=True, creationflags=0x08000000, encoding="utf-8",
                            env={**os.environ, "PETS_DRIVEN_PARK":"1", "PETS_DRIVEN_READ_LINK":str(link.resolve())},
                            timeout=12)
    spec = json.loads(result.stdout.strip())
    assert os.path.samefile(spec["TargetPath"], os.environ["TEST_APP"])
    assert os.path.samefile(spec["WorkingDirectory"], os.path.dirname(os.environ["TEST_APP"]))
    assert os.path.samefile(spec["IconLocation"].rsplit(",", 1)[0].strip('"'), fixture)
    flag, key = spec["Arguments"].split()
    assert flag == "--profile" and len(key) == 32 and int(key, 16) > 0
    return [flag, key]


def save_links(main, work, program):
    folder = work / "webview" / "shortcuts"
    main.get_by_text("保存启动快捷方式", exact=True).click()
    link = folder / "星光笔记 · 桌宠共居.lnk"
    for _ in range(55):
        main.wait_for_timeout(80)
        if link.exists() and link.stat().st_size > 76:
            break
    assert link.is_file(), main.locator("body").inner_text()[-350:]
    first = link.read_bytes()
    args = link_args(link)
    second = change(main, "shortcut", id=program["id"])
    assert second == "星光笔记 · 桌宠共居 (2).lnk"
    assert (folder / second).is_file() and link.read_bytes() == first
    assert link_args(folder / second) == args
    assert args[1] not in json.dumps(view(main))
    print("Passed: two distinct .lnk files, verified target, arguments, icon and stable binding.",flush=True)
    return args


def run():
    os.environ["PETS_DRIVEN_FIXTURE"]=str(fixture)
    os.environ["PETS_DRIVEN_DIAGNOSTIC"]="1"
    with launch() as (host,main,over,work):
        assert view(main)["total"]==0
        sample_sheets(main, work)
        with paper() as win:
            p=register(main)
            style=p["design"]
            over.wait_for_selector('.room-art[data-render^="moc3"]')
            # Attaching an existing app must not trigger a false opening.
            assert not over.locator(".room-splash").is_visible()
            for i in range(16):
                win.stdin.write("light\n" if i%2 else "dark\n")
                win.stdin.flush()
                assert win.stdout.readline().strip()=="ok"
                main.wait_for_timeout(480)
                status=view(main)
                if status["programs"][-1]["attached"]:
                    break
            print("Compositor",status["backdropState"],status["programs"][-1]["attached"],flush=True)
            assert status["programs"][-1]["attached"]==1, status["backdropState"]
            assert str(fixture).lower() == change(main,"location",id=p["id"]).lower()
            assert str(fixture).lower() not in json.dumps(status).lower()
            assert main.locator(".pr-path").inner_text().lower() == str(fixture).lower()
            main.locator(".hh-toast").wait_for(state="hidden")
            main.screenshot(path=str(root/"program-saved.png"))
            args = save_links(main, work, p)
            guest_routes(main,over,{"id":p["id"],"name":p["name"]},style)
            with paper():
                s=wait(main,lambda s:s["total"]==2)
                assert len(s["pets"])==1 and s["pets"][0]["count"]==2
                over.wait_for_selector('.room-splash[data-application="app-1"][data-provider="antigravity"]:visible')
                main.wait_for_timeout(960)
                intro=over.locator(".room-splash")
                assert intro.get_attribute("data-compact")=="true"
                assert intro.get_attribute("data-scene")=="antigravity"
                assert intro.get_attribute("aria-label")=="星光笔记 开屏"
                assert intro.bounding_box()["width"]<=641
                intro.screenshot(path=str(root/"program-opening.png"))
                over.keyboard.press("Escape")
                intro.wait_for(state="hidden")
                cmd={"id":p["id"],"name":p["name"]}
                muted={**style,"pet":{**style["pet"],"enabled":False}}
                change(main,"save",**cmd,design=muted)
                wait(main,lambda s:s["programs"][-1]["windows"]==2 and not s["pets"])
                plain={**style,"background":{**style["background"],"enabled":False},"pet":{"enabled":True,"role":"deepseek"}}
                change(main,"save",**cmd,design=plain)
                snap=wait(main,lambda s:s["total"]==2 and not s["programs"][-1]["attached"])
                assert snap["pets"][0]["provider"]=="deepseek"
                command(main,"options",options={**snap["options"],"limits":{"uniform":2,"separate":False,"byType":{}}})
                wait(main,lambda s:len(s["pets"])==2)
                main.wait_for_timeout(720)
                assert over.locator(".room-actor").count()==2
                assert not intro.is_visible()
                verify_hidden(host.pid)
                print("Passed: auto splash, independent portrait choices, toggles, merged and expanded real windows.",flush=True)
            wait(main,lambda s:s["total"]==1)
        wait(main,lambda s:s["total"]==0)
    # Exercise the extracted command line in the isolated host. The offscreen
    # guard is at the OS boundary, after profile lookup and window matching.
    with launch(work=work, arguments=args) as (host,main,over,work):
        assert view(main)["programs"][-1]["design"]==plain
        wait(main,lambda s:s.get("startupError")=="离屏测试不会启动外部程序")
    with paper(), launch(work=work, arguments=args) as (host,main,over,work):
        wait(main,lambda s:s.get("startupError")=="离屏测试不会切换外部窗口")
        print("Passed: shortcut resolves a new instance or the existing window.",flush=True)
    with launch(work=work) as (host,main,over,work):
        assert view(main)["programs"][-1]["design"]==plain
        with paper():
            wait(main,lambda s:s["total"]==1)
            change(main,"remove",id=p["id"])
            wait(main,lambda s:len(s["programs"])==3 and s["total"]==0)
            verify_hidden(host.pid)
        print("Passed: program removal, restart, privacy and tracking lifetime.",flush=True)
    with launch(work=work,arguments=args) as (_,main,_,_):
        wait(main,lambda s:"已失效" in (s.get("startupError") or ""))
        assert view(main)["total"]==0
        print("Passed: an old link cannot launch a deleted or replaced program.", flush=True)

if __name__=="__main__":
    run()
