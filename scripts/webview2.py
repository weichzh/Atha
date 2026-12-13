import ctypes
import os
import time
from ctypes import wintypes

import psutil
from reader_host import checked, running


def import_book(command, profile, quiet):
    checked(
        [*command, "--verify-import"],
        {**os.environ, "LOCALAPPDATA": str(profile)},
        180,
        quiet,
    )


def imported_root(profile, version):
    return profile / "Atha" / "ImportedBooks" / version


def completed(pid):
    user = ctypes.WinDLL("user32", use_last_error=True)
    callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    user.EnumWindows.argtypes = [callback, wintypes.LPARAM]
    user.GetWindowThreadProcessId.argtypes = [
        wintypes.HWND,
        ctypes.POINTER(wintypes.DWORD),
    ]
    user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    matches = []

    @callback
    def inspect_window(hwnd, _):
        owner = wintypes.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid:
            title = ctypes.create_unicode_buffer(256)
            user.GetWindowTextW(hwnd, title, len(title))
            if title.value == "Atha Reader Verification Complete":
                matches.append(hwnd)
        return True

    if not user.EnumWindows(inspect_window, 0):
        raise ctypes.WinError(ctypes.get_last_error())
    return bool(matches)


def snapshot(process):
    members = [process, *process.children(recursive=True)]
    rss = 0
    count = 0
    for member in members:
        try:
            rss += member.memory_info().rss
            count += 1
        except psutil.NoSuchProcess:
            continue
    if process.poll() is not None:
        raise SystemExit("宿主在验证完成前退出")
    return count, rss


def measure(command):
    peak = count = samples = 0
    with running([*command, "--hold-after-verify"], os.environ, False) as process:
        deadline = time.monotonic() + 180
        while time.monotonic() < deadline:
            time.sleep(0.1)
            size, rss = snapshot(process)
            if rss:
                samples += 1
                peak = max(peak, rss)
                count = max(count, size)
            if samples >= 5 and completed(process.pid):
                break
        else:
            raise SystemExit("内存测量超时")
        if count < 2 or not peak:
            raise SystemExit("未测得 WebView2 子进程内存")
    return round(peak / 2**20, 1), count, samples


def memory(command):
    runs = [measure(command) for _ in range(3)]
    peak, count, _ = max(runs, key=lambda run: run[0])
    return {
        "peak_processes": count,
        "peak_working_set_mib": peak,
        "memory_run_peaks_mib": [row[0] for row in runs],
        "memory_samples": [row[2] for row in runs],
    }


def recovery(command):
    args = [*command, "--state-probe"]
    with running([*args, "write", "--hold-after-verify"], os.environ, False) as process:
        deadline = time.monotonic() + 15
        while process.poll() is None and time.monotonic() < deadline:
            if completed(process.pid):
                break
            time.sleep(0.1)
        else:
            raise SystemExit("未收到写入完成信号")
        if snapshot(process)[0] < 2:
            raise SystemExit("未检测到 WebView2 子进程")
    checked([*args, "read"], os.environ, 180, False)
    return {"crash_recovery": "pass"}
