import csv
import math
import os
import statistics
import subprocess
import time
from contextlib import contextmanager
from pathlib import Path

import psutil

MANIFEST = ".atha-reader.json"


def inside(root, relative):
    path = (root / relative).resolve()
    if (
        Path(relative).is_absolute()
        or not path.is_relative_to(root.resolve())
        or not path.is_file()
    ):
        raise SystemExit("输入文件必须位于书籍目录内")
    return path


def prepared(root, entry, manifest):
    if (entry is None) == (manifest is None):
        raise SystemExit("请指定一个章节或清单")
    value = entry if manifest is None else manifest
    inside(root, value)
    return [
        "--book-root",
        root.resolve(),
        "--entry" if manifest is None else "--manifest",
        value,
    ]


def stop_tree(process):
    if process.poll() is not None:
        return
    try:
        children = process.children(recursive=True)
    except psutil.NoSuchProcess:
        return
    try:
        process.kill()
    except psutil.NoSuchProcess:
        pass
    for child in reversed(children):
        try:
            child.kill()
        except psutil.NoSuchProcess:
            continue
    process.wait(timeout=10)
    _, alive = psutil.wait_procs(children, timeout=10)
    if alive:
        raise SystemExit("宿主退出后仍有子进程存活")


@contextmanager
def running(command, env, quiet):
    stream = subprocess.DEVNULL if quiet else None
    with psutil.Popen(
        command,
        env=env,
        stdout=stream,
        stderr=stream,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ) as process:
        try:
            yield process
        finally:
            stop_tree(process)


def checked(command, env, timeout, quiet):
    with running(command, env, quiet) as process:
        try:
            code = process.wait(timeout=timeout)
        except (subprocess.TimeoutExpired, psutil.TimeoutExpired):
            raise SystemExit(f"验证超时，时限为 {timeout} 秒") from None
        if code:
            raise SystemExit(f"验证进程退出，退出码 {code}")


def summarize(directory, run_id, profile):
    limits = {
        "cold_start": 2000,
        "first_stable": 750,
        "hot_open": 120,
        "page_turn": 50,
        "font_reflow": 150,
    }
    if profile == "formula-heavy":
        limits.update(cold_start=1500, hot_open=200)
    files = list(directory.glob(f"{run_id}-*.csv"))
    if len(files) != 11:
        raise SystemExit("应有 11 个原始性能文件")
    samples = {stage: [] for stage in limits}
    for file in files:
        with file.open(encoding="utf-8-sig", newline="") as stream:
            for row in csv.DictReader(stream):
                if row["run_id"] != run_id:
                    raise SystemExit("性能记录批次不匹配")
                if row["stage"] in samples:
                    value = float(row["duration_ms"])
                    if not math.isfinite(value) or value < 0:
                        raise SystemExit("无效的耗时")
                    samples[row["stage"]].append(value)
    summaries = []
    for stage, values in samples.items():
        if len(values) != 10:
            raise SystemExit(f"{stage} 应有 10 次采样，实际 {len(values)}")
        p95 = sorted(values)[math.ceil(len(values) * 0.95) - 1]
        summaries.append(
            {
                "run_id": run_id,
                "stage": stage,
                "samples": len(values),
                "median_ms": f"{statistics.median(values):.3f}",
                "p95_ms": f"{p95:.3f}",
                "p95_limit_ms": limits[stage],
                "within_limit": p95 <= limits[stage],
            }
        )
    output = directory / f"{run_id}-summary.csv"
    with output.open("x", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=summaries[0].keys())
        writer.writeheader()
        writer.writerows(summaries)
    print(output)
    failures = [row["stage"] for row in summaries if not row["within_limit"]]
    if failures:
        raise SystemExit("P95 超限 " + ", ".join(failures))
    return summaries


def benchmark(command, profile):
    run_id = f"{time.time_ns() // 1_000_000}-{os.getpid()}"
    args = [*command, "--verify-sample", "--benchmark-run", run_id]
    for mode, count in (("cold", 10), ("hot", 1)):
        for index in range(1, count + 1):
            checked(
                [*args, "--sample", str(index), "--benchmark", mode],
                os.environ,
                60,
                False,
            )
    return summarize(Path("artifacts/local/benchmarks"), run_id, profile)
