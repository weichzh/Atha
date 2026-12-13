import argparse
import hashlib
import json
import math
import os
import statistics
import subprocess
import tempfile
import time
from pathlib import Path

from cargo_artifact import executable

BACKEND = ["test", "--locked", "-p", "atha-backend", "--test"]


def epub(source, root):
    if not source.is_file():
        raise SystemExit("EPUB 文件不可用")
    args = ["cargo", *BACKEND, "epub_import", "--quiet", "--release"]
    subprocess.run(args, check=True)
    library = root / "library"
    library.mkdir()
    result = subprocess.run(
        [*args, "seeds_private_formula_gui_benchmark", "--", "--ignored", "--exact"],
        check=False,
        env={
            **os.environ,
            "ATHA_EPUB_GATE_SOURCE": str(source.resolve()),
            "ATHA_EPUB_GATE_LIBRARY_ROOT": str(library),
        },
        capture_output=True,
    )
    if result.returncode or b"1 passed" not in result.stdout:
        raise SystemExit("EPUB 发布构建导入失败")
    print("epub_import_tests=passed\nrelease_import_probe=passed")


def fb2(root):
    subprocess.run(["node", "--test", "reader/web/reader-state.test.mjs"], check=True)
    subprocess.run(["cargo", "fmt", "--all", "--check"], check=True)
    subprocess.run(
        ["cargo", "clippy", *BACKEND[1:], "fb2_import", "--", "-D", "warnings"],
        check=True,
    )
    args = ["cargo", *BACKEND, "fb2_import"]
    subprocess.run(args, check=True)
    subprocess.run(
        [*args, "writes_fb2_gate_fixture", "--", "--ignored", "--exact"],
        env={**os.environ, "ATHA_FB2_GATE_OUTPUT": str(root)},
        check=True,
    )
    digest = hashlib.sha256((root / "fb2-gate.fb2").read_bytes()).hexdigest()
    if digest != "155225e7aa977574c5f75559f58ad121004bf714b91e10caeacd774da5550186":
        raise SystemExit("FB2 样本摘要不匹配")
    (book,) = (p for p in (root / "fb2-gate-imports").iterdir() if p.is_dir())
    manifest = json.loads((book / ".atha-reader.json").read_bytes())
    counts = {key: len(manifest[key]) for key in ("sections", "resources", "toc")}
    if (
        manifest["schema"] != 1
        or manifest["contentVersion"] != book.name
        or counts != {"sections": 4, "resources": 1, "toc": 3}
    ):
        raise SystemExit("FB2 导入清单不匹配")
    chapter = (book / ".atha-fb2/section-0002.xhtml").read_text(encoding="utf-8")
    if not all(
        token in chapter
        for token in ("正文", "section-0004.xhtml#note-1", "images/image-0001.png")
    ):
        raise SystemExit("FB2 正文缺失预期内容")
    print(
        json.dumps(
            dict(
                counts,
                fixture_sha256=digest,
                content_version=book.name,
                gate_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
            )
        )
    )


def kindle(runs):
    import psutil

    subprocess.run(["cargo", "fmt", "--all", "--check"], check=True)
    args = [*BACKEND, "kindle_import"]
    subprocess.run(["cargo", *args], check=True)
    binary = executable("kindle_import", [*args, "--release", "--no-run"], os.environ)
    for test, limit_ms, limit_kib in (
        ("imports_private_kf8_samples", 468, 51216),
        ("rejects_private_dictionary_before_expansion", 2000, 131072),
    ):
        command = [binary, test, "--ignored", "--exact"]
        if b"1 passed" not in subprocess.check_output(
            command, stderr=subprocess.DEVNULL
        ):
            raise SystemExit("Kindle 预热未执行指定测试")
        durations, peaks = [], []
        for _ in range(runs):
            start = time.perf_counter()
            with psutil.Popen(
                command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
            ) as process:
                peak = 0
                while process.poll() is None:
                    try:
                        peak = max(peak, math.ceil(process.memory_info().rss / 1024))
                    except psutil.NoSuchProcess:
                        break
                    time.sleep(0.001)
                if process.wait() or not peak:
                    raise SystemExit(f"{test} 执行失败或未取得内存读数")
            durations.append((time.perf_counter() - start) * 1000)
            peaks.append(peak)
        index = math.ceil(runs * 0.95) - 1
        p95, rss = sorted(durations)[index], sorted(peaks)[index]
        print(
            f"{test} runs={runs} median_ms={statistics.median(durations):.1f} p95_ms={p95:.1f} peak_rss_p95_kib={rss}"
        )
        if p95 > limit_ms or rss > limit_kib:
            raise SystemExit("Kindle 导入超过性能预算")


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("fb2")
    commands.add_parser("epub").add_argument(
        "--epub", type=Path, required=True, action="append"
    )
    bench = commands.add_parser("kindle")
    bench.add_argument("--runs", type=int, default=10)
    bench.add_argument("--private", action="store_true", required=True)
    args = parser.parse_args()
    if args.command == "kindle":
        if not 1 <= args.runs <= 100:
            parser.error("次数应为 1 至 100")
        return kindle(args.runs)
    Path(".tmp").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=".tmp") as work:
        root = Path(work).resolve()
        if args.command == "fb2":
            return fb2(root)
        if len(args.epub) != 1:
            parser.error("只能指定一个 EPUB")
        epub(args.epub[0], root)


if __name__ == "__main__":
    main()
