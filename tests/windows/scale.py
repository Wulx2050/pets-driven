"""Exercise a large synthetic active set through the native reader and both hidden WebViews."""

import json
import sqlite3
import time

from desktop import command, launch, root, view


def members(main, **query):
    return main.evaluate(
        'query=>window.__TAURI_INTERNALS__.invoke("harness_sessions",{query})', query
    )


def wait_for(main, check, seconds=15):
    start = time.monotonic()
    while time.monotonic() - start < seconds:
        s = view(main)
        if check(s):
            return s, time.monotonic() - start
        main.wait_for_timeout(100)
    raise AssertionError((s["total"], s["groups"]))


if __name__ == "__main__":
    with launch() as (_, main, over, work):
        command(main, "options", options={**view(main)["options"], "splash": False})
        db = sqlite3.connect(work / "gemini/antigravity/conversation_summaries.db")
        db.executescript(
            """WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM ids WHERE n<10000)
            INSERT INTO conversation_summaries SELECT 'room-'||n,printf('%08d',n),
            CASE n WHEN 1 THEN 'WAITING_FOR_INPUT' ELSE 'RUNNING' END,1,0,0,null FROM ids;"""
        )
        db.commit()
        s, elapsed = wait_for(main, lambda v: v["total"] == 10000)
        payload = json.dumps(s, ensure_ascii=False).encode()
        assert len(s["pets"]) == 1 and len(payload) < 3000 and b"room-" not in payload
        slot = s["pets"][0]
        assert slot["count"] == 10000 and slot["phase"] == "waiting" and slot["alerts"] == 1
        over.wait_for_selector(".room-actor", state="attached")
        assert over.locator(".room-actor").count() == 1
        print("10,000 active, actors", len(s["pets"]), "view bytes", len(payload),
              "time to aggregate", round(elapsed, 3), flush=True)
        assert members(main, phase="waiting")["total"] == 1
        assert members(main, number=9500)["rows"][0]["number"] == 9500
        last = members(main, page=416)
        assert (last["pages"], len(last["rows"])) == (417, 16)
        main.locator(".hh-side nav button").filter(has_text="会话").click()
        main.wait_for_selector(".hh-resident", state="attached")
        main.wait_for_timeout(450)
        assert main.locator(".hh-resident").count() == 24
        main.screenshot(path=str(root / "native-bulk.png"), timeout=4500)
        db.execute("""UPDATE conversation_summaries SET status='ERROR'
                      WHERE conversation_id='room-9999'""")
        db.commit()
        s, delay = wait_for(main, lambda v: v["pets"][0]["alerts"] == 2)
        assert s["pets"][0]["phase"] == "waiting"
        assert members(main, phase="failed")["total"] == 1
        assert members(main, attention=True)["total"] == 2
        main.evaluate("document.querySelector('.hh-side nav button').click()")
        main.wait_for_selector(".hh-action", state="attached")
        main.evaluate("document.querySelector('.hh-action').click()")
        main.wait_for_function("document.querySelectorAll('.hh-resident').length === 2")
        assert main.locator('[aria-label="筛选状态"]').input_value() == "attention"
        main.screenshot(path=str(root / "native-alerts.png"), timeout=4500)
        db.execute("""UPDATE conversation_summaries SET status='CASCADE_RUN_STATUS_IDLE',
                      not_fully_idle=0 WHERE conversation_id='room-1'""")
        db.commit()
        s, _ = wait_for(main, lambda v: v["pets"][0]["phase"] == "failed")
        assert s["pets"][0]["id"] == slot["id"]
        main.wait_for_function("document.querySelectorAll('.hh-resident').length === 1")
        db.close()
        limits = {"uniform": 1, "separate": True, "byType": {"antigravity": 4}}
        command(main, "options", options={**s["options"], "limits": limits})
        s, _ = wait_for(main, lambda v: len(v["pets"]) == 4)
        assert sum(x["count"] for x in s["pets"]) == 10000
        main.wait_for_timeout(400)
        assert over.locator(".room-actor").count() == 4
        command(main, "options", options={**s["options"], "monitor": False})
        s, _ = wait_for(main, lambda v: v["total"] == 0)
        print("Passed: 417 pages, per-session search, update after",round(delay,3),
              "s, failure escalation, expand, retire.", flush=True)
