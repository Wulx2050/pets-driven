"""Exercise repeated launches on the production path with isolated logs.

Run on an interactive Windows session with the app closed. This opt-in test
can discover open clients. It never launches, focuses or closes a client.
"""

import ctypes
import os
import subprocess
import time
from ctypes import wintypes

from desktop import exe, launch, view

user = ctypes.WinDLL("user32")
user.FindWindowW.restype = wintypes.HWND
user.FindWindowW.argtypes = (wintypes.LPCWSTR, wintypes.LPCWSTR)
user.GetWindowThreadProcessId.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.DWORD))
user.IsWindowVisible.argtypes = (wintypes.HWND,)
user.PostMessageW.argtypes = (
    wintypes.HWND,
    wintypes.UINT,
    wintypes.WPARAM,
    wintypes.LPARAM,
)
TITLE = "桌宠共居 · Pets Driven"
WM_CLOSE = 0x0010


def wait_for_visibility(proc, hwnd, expected):
    end = time.monotonic() + 3
    while time.monotonic() < end:
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        assert pid.value == proc.pid and proc.poll() is None
        if bool(user.IsWindowVisible(hwnd)) == expected:
            return
        time.sleep(0.05)
    raise AssertionError(f"Expected window visibility {expected}")


def run():
    if user.FindWindowW(None, TITLE):
        raise RuntimeError("Quit the existing desktop app before running this test.")
    with launch(production_tray=True) as (proc, main, _, work):
        assert not view(main)["sandbox"]
        hwnd = user.FindWindowW(None, TITLE)
        assert hwnd
        wait_for_visibility(proc, hwnd, False)
        env = dict(os.environ)
        env.pop("PETS_DRIVEN_LAB", None)
        env.pop("PETS_DRIVEN_LIVE", None)
        env.update(
            CODEX_HOME=str(work / "codex"),
            DSH_HOME=str(work / "dsh"),
            GEMINI_HOME=str(work / "gemini"),
            PETDEX_HOME=str(work / "petdex"),
        )
        for _ in range(3):
            subprocess.run(
                [str(exe)],
                cwd=exe.parent,
                env=env,
                check=True,
                timeout=7,
                creationflags=0x08000000,
            )
            wait_for_visibility(proc, hwnd, True)
            assert user.FindWindowW(None, TITLE) == hwnd
            assert user.PostMessageW(hwnd, WM_CLOSE, 0, 0)
            wait_for_visibility(proc, hwnd, False)
    assert proc.returncode == 0
    print("Restored the same window three times and closed cleanly.")


if __name__ == "__main__":
    run()
