"""Mix 10,000 synthetic sessions across all three readers in a hidden Windows host."""

import json
import sqlite3
import time

import zstandard as zstd

from desktop import command, launch, root, view
from scale import members, wait_for


def event(kind, **fields):
    return (json.dumps({"type": kind, **fields}) + "\n").encode()


def seed_files(work, compressor):
    codex = work / "codex/sessions/2026/12/26"
    deepseek = work / "dsh/sessions/same"
    start = event("event_msg", payload={"type": "task_started"})
    turn = compressor.compress(event("turn/start", seq=1, data={}))
    for i in range(3000):
        meta = event("session_meta", payload={"id": f"c{i}", "cwd": "G:/same", "source": "vscode"})
        (codex / f"rollout-{i}.jsonl").write_bytes(meta + start)
        session = event("session", version=4, id=f"d{i}", cwd="G:/same", delegationDepth=0)
        (deepseek / f"session.{i}.jsonl.zstd").write_bytes(compressor.compress(session) + turn)
    return codex / "rollout-2999.jsonl", deepseek / "session.2999.jsonl.zstd"


if __name__ == "__main__":
    with launch() as (_, main, overlay, work):
        command(main, "options", options={**view(main)["options"], "splash": False})
        compressor = zstd.ZstdCompressor()
        start = time.monotonic()
        with sqlite3.connect(work / "gemini/antigravity/conversation_summaries.db") as db:
            db.executescript(
                """WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM ids WHERE n<4000)
                INSERT INTO conversation_summaries SELECT 'room-'||n,printf('%08d',n),
                CASE n WHEN 1 THEN 'WAITING_FOR_INPUT' ELSE 'RUNNING' END,1,0,0,null FROM ids;"""
            )
        db.close()
        codex, deepseek = seed_files(work, compressor)
        snapshot, _ = wait_for(main, lambda v: v["total"] == 10000, seconds=75)
        payload = json.dumps(snapshot, ensure_ascii=False).encode()
        assert len(snapshot["pets"]) == 3 and len(payload) < 5000
        print("10,000 active across three readers, snapshot bytes", len(payload),
              "time including writes", round(time.monotonic() - start, 3), flush=True)
        for group, count in (("codex", 3000), ("antigravity", 4000), ("deepseek", 3000)):
            assert members(main, group=group)["total"] == count

        with codex.open("ab") as f:
            f.write(event("event_msg", payload={"type": "request_user_input"}))
        with deepseek.open("ab") as f:
            f.write(compressor.compress(event("approval/asked", seq=2, data={})))
        updated, delay = wait_for(main, lambda v: sum(p["alerts"] for p in v["pets"]) == 3)
        assert all(p["alerts"] == 1 for p in updated["pets"])
        assert members(main, attention=True)["total"] == 3
        overlay.wait_for_function("document.querySelectorAll('.room-actor').length === 3")
        print("PASS three pending decisions after latest appends", round(delay, 3), flush=True)
        main.wait_for_timeout(900)
        main.screenshot(path=str(root / "native-mixed.png"), timeout=4500)
        overlay.screenshot(path=str(root / "native-mixed-pets.png"), omit_background=True, timeout=4500)
        main.evaluate("document.querySelector('.hh-all-alerts').click()")
        main.wait_for_function("document.querySelectorAll('.hh-resident').length === 3")
        main.screenshot(path=str(root / "native-mixed-attention.png"), timeout=4500)
        main.evaluate("document.querySelector('.hh-side nav button').click()")
        main.wait_for_selector(".hh-action", state="attached")
        main.evaluate("document.querySelector('.hh-action').click()")
        main.wait_for_function("document.querySelectorAll('.hh-resident').length === 1")
        print("PASS one click for all three decisions, one for a single group", flush=True)
