"""Use the hidden Windows overlay to grab, relocate and wake a moving guest."""

from desktop import command, launch, root, verify_hidden, view


def point(canvas, fx=0.49, fy=0.58):
    # Choose ink near the torso (or the head in a prone drawing). An empty
    # corner of the much wider walking canvas must stay click-through.
    return canvas.evaluate("""(c,[fx,fy])=>{
        const image=c.getContext("2d").getImageData(0,0,c.width,c.height).data;
        const b=c.getBoundingClientRect();
        let best=Infinity, at;
        for(let row=0;row<c.height;row+=3)for(let col=0;col<c.width;col+=3){
            if(image[(row*c.width+col)*4+3]<225)continue;
            const x=col/c.width,y=row/c.height,d=(x-fx)**2+(y-fy)**2;
            if(d<best){at=[b.left+b.width*x,b.top+b.height*y];best=d}
        }
        return at
    }""", [fx, fy])


def action(page, canvas, title):
    page.mouse.click(*point(canvas), button="right")
    page.locator(".room-menu:visible").get_by_text(title, exact=True).click()


def run():
    with launch() as (proc, main, overlay, _):
        command(main, "ensemble")
        state = view(main)
        slots = [s["id"] for s in state["pets"]]
        cat = next(key for key in slots if key.startswith("antigravity#"))
        positions = {
            key: {"screen": 0, "x": 2300 + 2700 * i, "y": 6310}
            for i, key in enumerate(slots)
        }
        command(main, "options", options={**state["options"], "size": 222, "positions": positions})
        node = f'.room-actor[data-id="{cat}"] .room-art'
        canvas = overlay.locator(node)
        overlay.wait_for_selector(node + '[data-render="cel-run"]', timeout=15500)
        overlay.mouse.move(*point(canvas))
        overlay.mouse.down()
        overlay.wait_for_timeout(160)
        held = canvas.bounding_box()
        overlay.wait_for_timeout(250)
        assert abs(canvas.bounding_box()["x"] - held["x"]) < 2
        # Use the pointer's current location so the held frame cannot drift.
        x, y = point(canvas)
        dest = (x + 97, y - 194)
        overlay.mouse.move(*dest, steps=9)
        overlay.wait_for_timeout(120)
        overlay.mouse.up()
        overlay.wait_for_timeout(800)
        pins = view(main)["options"]["positions"]
        assert pins[cat] != positions[cat] and pins[cat]["y"] < positions[cat]["y"] - 500, pins
        assert all(pins[k] == positions[k] for k in slots if k != cat)
        parked = canvas.bounding_box()
        assert parked["y"] < held["y"] - 90
        action(overlay, canvas, "趴下小睡")
        overlay.wait_for_selector('.room-field[data-activity="nap"]')
        overlay.wait_for_timeout(4700)
        assert canvas.get_attribute("data-render") == "cel-rest"
        assert any("睡着了" in label for label in overlay.locator(".room-badge").all_text_contents())
        overlay.mouse.click(*point(canvas, 0.27, 0.84))
        overlay.wait_for_selector(".room-speech:visible")
        overlay.wait_for_selector(node + '[data-render^="moc3"]')
        action(overlay, canvas, "追逐打闹")
        overlay.wait_for_selector('.room-field:is([data-activity="tag"],[data-activity="round"])')
        overlay.wait_for_selector('.room-art[data-render="cel-play"]')
        overlay.screenshot(path=str(root / "manual-chase.png"), omit_background=True)
        assert pins == view(main)["options"]["positions"]
        command(main, "options", options={**view(main)["options"], "quiet": True})
        overlay.wait_for_function('document.querySelectorAll(\'.room-art[data-render^="moc3"]\').length === 3')
        assert abs(canvas.bounding_box()["y"] - parked["y"]) < 2
        assert abs(canvas.bounding_box()["x"] - parked["x"]) < 2
        verify_hidden(proc.pid)
        print("Grab in mid-run, drag, prone hit, wake, immediate chase and saved return passed.", flush=True)


if __name__ == "__main__":
    run()
