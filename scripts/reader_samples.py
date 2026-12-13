import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

from cargo_artifact import reader_host
from export_reader_sample import (
    all_xhtml_entries,
    export_book_sample,
    export_sample,
    fixture_output,
    sha256,
)
from reader_host import MANIFEST, checked, inside, prepared
from webview2 import import_book, imported_root

LARGE_ID = "math-history-r1"
BACKEND = ["cargo", "test", "--locked", "-p", "atha-backend", "--test"]


def sample_config(identifier):
    samples = json.loads(Path("reader/samples.json").read_bytes())
    matches = [item for item in samples if item["id"] == identifier]
    if len(matches) != 1:
        raise SystemExit("样本编号必须对应唯一记录")
    return matches[0]


def large_source(path):
    config = sample_config(LARGE_ID)
    source = path or Path(config["source"])
    if sha256(source) != config["contentVersion"]:
        raise SystemExit("大书摘要不匹配")
    return source, config


def large_book(path):
    source, config = large_source(path)
    output = "math-history-r8"
    export_book_sample(
        Path.cwd(), source, all_xhtml_entries(source, config["exportEntries"]), output
    )
    root = fixture_output(Path.cwd(), output)
    manifest = json.loads(inside(root, MANIFEST).read_bytes())
    if (
        len(manifest["sections"]) != 173
        or manifest["contentVersion"] != config["contentVersion"]
    ):
        raise SystemExit("大书清单不匹配")
    return (
        root,
        config["entry"],
        {
            "source_mib": round(source.stat().st_size / 2**20, 2),
            "sections": 173,
            "resources": len(manifest["resources"]),
        },
    )


def validate_sample(root, sample):
    if sample.get("manifest"):
        manifest = json.loads(inside(root, sample["manifest"]).read_bytes())
        entries = [section["href"] for section in manifest["sections"]]
        if (
            manifest["contentVersion"] != sample["contentVersion"]
            or len(entries) != sample.get("expectedSections", 1)
            or entries != sample["exportEntries"]
        ):
            raise SystemExit("样本版本或章节顺序不匹配")
        for entry, token in zip(entries, sample["sectionContains"], strict=True):
            if token not in inside(root, entry).read_text(encoding="utf-8"):
                raise SystemExit("样本章节内容不匹配")
    text = inside(root, sample["entry"]).read_text(encoding="utf-8")
    if sample["contains"] not in text or any(
        s in text for s in sample.get("excludes", [])
    ):
        raise SystemExit("章节边界不匹配")
    if bool(re.search(r"math-(inline|display)", text)) != sample["requireFormulas"]:
        raise SystemExit("章节公式标记不匹配")
    if sample["requireCodeBlock"] and not re.search(
        r"<pre\b[^>]*>.*?<code\b", text, re.DOTALL | re.IGNORECASE
    ):
        raise SystemExit("章节缺少代码块")


def sample_check(identifier):
    sample = sample_config(identifier)
    root = Path(sample["root"])
    if sample.get("source"):
        entries = sample["exportEntries"]
        source = Path(sample["source"])
        if len(entries) == 1:
            export_sample(Path.cwd(), source, entries[0], None, root.name)
        else:
            export_book_sample(Path.cwd(), source, entries, root.name)
    validate_sample(root, sample)
    manifest = sample.get("manifest")
    args = prepared(root, None if manifest else sample["entry"], manifest)
    command = [reader_host(), *args, "--verify-sample"]
    checked(command, os.environ, 60, False)
    if identifier == LARGE_ID:
        for mode in ("write", "read"):
            checked([*command, "--state-probe", mode], os.environ, 60, False)
    return {"sample": identifier, "host": "pass"}


def importer(target):
    subprocess.run(["cargo", "fmt", "--all", "--check"], check=True)
    subprocess.run(
        ["cargo", "clippy", *BACKEND[2:], target, "--", "-D", "warnings"], check=True
    )
    subprocess.run([*BACKEND, target], check=True)


def import_manifest(root, version, counts):
    manifest = json.loads(inside(root, MANIFEST).read_bytes())
    if (
        manifest["schema"] != 1
        or manifest["contentVersion"] != version
        or tuple(len(manifest[key]) for key in ("sections", "resources", "toc"))
        != counts
    ):
        raise SystemExit("导入清单的版本或数量不匹配")
    return manifest


def epub_check(path, work):
    source, config = large_source(path)
    version = config["contentVersion"]
    importer("epub_import")
    command = [reader_host(), "--epub", source.resolve()]
    import_book(command, work, False)
    book = imported_root(work, version)
    import_manifest(book, version, (173, 2527, 197))
    manifest = book / MANIFEST
    timestamp = manifest.stat().st_mtime_ns
    import_book(command, work, False)
    if manifest.stat().st_mtime_ns != timestamp:
        raise SystemExit("重复打开时重写了导入清单")
    return {
        "source_sha256": version,
        "sections": 173,
        "resources": 2527,
        "toc_items": 197,
        "host": "pass",
    }


def cbz_check(work, backend_only):
    importer("cbz_import")
    subprocess.run(
        [
            *BACKEND,
            "cbz_import",
            "writes_cbz_gate_fixture",
            "--",
            "--ignored",
            "--exact",
        ],
        env={**os.environ, "ATHA_CBZ_GATE_OUTPUT": str(work)},
        check=True,
    )
    version = sha256(work / "cbz-gate.cbz")
    if version != "5957e1a0daed2ed0a3a8b1439585cb7651d5478fe5cd51cde0401c7878eb30ed":
        raise SystemExit("CBZ 样本摘要不匹配")
    book = work / "cbz-gate-imports" / version
    manifest = import_manifest(book, version, (4, 4, 4))
    if [row["label"] for row in manifest["toc"]] != [
        f"pages/{n}.png" for n in (1, 2, 3, 10)
    ]:
        raise SystemExit("CBZ 目录自然排序不匹配")
    if not backend_only:
        import_book([reader_host(), *prepared(book, None, MANIFEST)], work, False)
    return {
        "fixture_sha256": version,
        "gate_sha256": sha256(Path(__file__)),
        "sections": 4,
        "resources": 4,
        "toc_items": 4,
        "host": "skipped" if backend_only else "pass",
    }


def text_check(args, work):
    private = os.environ.pop("ATHA_LOCAL_TXT_SAMPLE", None)
    if args.private and (not private or not Path(private).is_file()):
        raise SystemExit("需要通过 ATHA_LOCAL_TXT_SAMPLE 指定有效的 TXT 样本")
    if not all(Path(file).is_file() for file in ("README.md", "docs/READER-CORE.md")):
        raise SystemExit("缺少仓库 Markdown 样本")
    test = [*BACKEND, "text_import"]
    subprocess.run(test, check=True)
    if args.private:
        checked(
            [*test, "imports_private_local_txt_sample", "--", "--ignored", "--exact"],
            {**os.environ, "ATHA_LOCAL_TXT_SAMPLE": str(Path(private).resolve())},
            600,
            True,
        )
    roots = [(path, False) for path in args.markdown]
    if args.txt:
        roots.append((args.txt, True))
    results = []
    if roots:
        binary = reader_host()
    for root, is_txt in roots:
        try:
            manifest = json.loads(inside(root, MANIFEST).read_bytes())
            sections, toc = len(manifest["sections"]), len(manifest["toc"])
            if manifest["schema"] != 1 or not 1 <= sections <= 1000 or toc > 2000:
                raise SystemExit("文本清单超出范围")
            if is_txt and (not 2 <= sections <= 16 or toc != 1134):
                raise SystemExit("TXT 清单数量不匹配")
            with tempfile.TemporaryDirectory(dir=work) as profile:
                import_book([binary, *prepared(root, None, MANIFEST)], profile, is_txt)
        except (OSError, ValueError, KeyError, TypeError):
            raise SystemExit("无法验证文本书籍目录或清单") from None
        results.append(
            {
                "format": "txt" if is_txt else "markdown",
                "sections": sections,
                "toc_items": toc,
            }
        )
    return {
        "backend_text_import": "passed",
        "private_txt": "passed" if args.private else "not-requested",
        "host_roots": results,
    }
