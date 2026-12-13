import argparse
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from cargo_artifact import reader_host
from reader_host import MANIFEST, benchmark, checked, prepared
from reader_samples import (
    cbz_check,
    epub_check,
    large_book,
    sample_check,
    sample_config,
    text_check,
)


def reader(args):
    if args.scenario == "sample":
        return sample_check(args.sample)
    root, entry, result = large_book(args.epub)
    if args.scenario == "search":
        pnpm = [shutil.which("pnpm") or "pnpm", "--dir", "reader/app"]
        subprocess.run([*pnpm, "build"], check=True)
        subprocess.run(
            [*pnpm, "exec", "node", "tests/kernel.browser.mjs", "--large-search"],
            check=True,
        )
        result["search"] = "288 results / 104 sections"
    elif args.scenario == "performance":
        result["performance"] = benchmark(
            [reader_host(), *prepared(root, entry, None)], "default"
        )
    else:
        from webview2 import memory, recovery

        check = memory if args.scenario == "memory" else recovery
        result.update(
            check([reader_host(), *prepared(root, None, MANIFEST), "--verify-sample"])
        )
    return result


def slice_check(args):
    default = sample_config("logic-1-2")
    root = args.root or Path(default["root"])
    entry = None if args.manifest is not None else args.entry or default["entry"]
    source = prepared(root, entry, args.manifest)
    if not args.benchmark_only:
        target = ["--locked", "-p", "atha-reader-host", "--lib"]
        subprocess.run(["cargo", "fmt", "--all", "--check"], check=True)
        subprocess.run(["cargo", "clippy", *target, "--", "-D", "warnings"], check=True)
        subprocess.run(["cargo", "test", *target], check=True)
    command = [reader_host(), *source]
    if args.verify_only:
        checked([*command, "--verify-import"], os.environ, 180, False)
        return {"import": "pass"}
    return benchmark(command, args.profile)


def parse():
    parser = argparse.ArgumentParser(allow_abbrev=False)
    commands = parser.add_subparsers(dest="command", required=True)
    gate = commands.add_parser("reader", allow_abbrev=False)
    gate.add_argument(
        "-Scenario",
        "--scenario",
        type=str.lower,
        choices=["sample", "search", "memory", "recovery", "performance"],
        required=True,
    )
    gate.add_argument("-SampleId", "--sample-id", dest="sample")
    gate.add_argument("-LargeEpub", "--large-epub", dest="epub", type=Path)
    section = commands.add_parser("slice", allow_abbrev=False)
    section.add_argument("-BookRoot", "--book-root", dest="root", type=Path)
    inputs = section.add_mutually_exclusive_group()
    inputs.add_argument("-Entry", "--entry")
    inputs.add_argument("-Manifest", "--manifest")
    section.add_argument("-BenchmarkOnly", "--benchmark-only", action="store_true")
    section.add_argument(
        "-VerifyImportOnly",
        "--verify-import-only",
        dest="verify_only",
        action="store_true",
    )
    section.add_argument(
        "-BenchmarkProfile",
        "--benchmark-profile",
        dest="profile",
        choices=["default", "formula-heavy"],
        default="default",
    )
    text = commands.add_parser("text", allow_abbrev=False)
    text.add_argument(
        "-IncludePrivateTxt",
        "--include-private-txt",
        dest="private",
        action="store_true",
    )
    text.add_argument(
        "-PreparedMarkdownBookRoot",
        "--prepared-markdown-book-root",
        dest="markdown",
        action="extend",
        nargs="+",
        type=Path,
        default=[],
    )
    text.add_argument(
        "-PreparedPrivateTxtBookRoot",
        "--prepared-private-txt-book-root",
        dest="txt",
        type=Path,
    )
    text.add_argument("-BackendOnly", "--backend-only", action="store_true")
    commands.add_parser("cbz", allow_abbrev=False).add_argument(
        "--backend-only", action="store_true"
    )
    commands.add_parser("epub", allow_abbrev=False).add_argument("--epub", type=Path)
    args = parser.parse_args()
    if args.command == "reader":
        if args.scenario == "sample":
            if (
                not re.fullmatch("[a-z0-9]+(?:-[a-z0-9]+)*", args.sample or "")
                or args.epub
            ):
                parser.error("Sample 需要有效的 --sample-id，且不能指定 --large-epub")
        elif args.sample is not None:
            parser.error("--sample-id 仅用于 Sample")
    if args.command == "slice" and args.verify_only and not args.manifest:
        parser.error("--verify-import-only 需要 --manifest")
    if args.command == "text":
        if args.backend_only and (args.markdown or args.txt):
            parser.error("--backend-only 不接受已导入的书籍目录")
        if not args.backend_only and not 1 <= len(args.markdown) <= 2:
            parser.error("需要一至两个 Markdown 书籍目录")
        if bool(args.txt) != (args.private and not args.backend_only):
            parser.error("TXT 宿主验证需要同时指定私有样本和已导入的 TXT 目录")
    return args


def main():
    args = parse()
    if (
        os.name != "nt"
        and not getattr(args, "backend_only", False)
        and not (args.command == "reader" and args.scenario == "search")
    ):
        raise SystemExit("WebView2 宿主验证需要 Windows")
    if args.command == "reader":
        return reader(args)
    if args.command == "slice":
        return slice_check(args)
    Path(".tmp").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=".tmp") as folder:
        work = Path(folder).resolve()
        if args.command == "text":
            return text_check(args, work)
        if args.command == "cbz":
            return cbz_check(work, args.backend_only)
        return epub_check(args.epub, work)


if __name__ == "__main__":
    print(json.dumps(main(), ensure_ascii=False))
