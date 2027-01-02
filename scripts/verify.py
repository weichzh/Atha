import argparse
import os
import shlex
import shutil
import subprocess
import sys
from fnmatch import fnmatchcase
from pathlib import Path

from doc_guard import ROOT, commit, git_output

BACKEND = "cargo test --locked -p atha-backend"
CHECKS = {
    "format": "cargo fmt --all --check",
    "types": "pnpm --dir reader/app check",
    "workspace": "cargo metadata --locked --no-deps --format-version 1",
    "routes": "python scripts/tests/test_verify.py",
    "workflow": "python scripts/tests/test_doc_guard.py",
    "fb2-gate": "mise run test:fb2",
    "tasks": "python scripts/tests/test_tasks.py",
    "reader-tools": "mise run test:reader-tools",
    "cbz-gate": "mise run windows:cbz -- --backend-only",
    "host-build": "python scripts/cargo_artifact.py",
    "backend-target": "mise run test:backend -- reader_slice",
    "acl": "python scripts/tests/test_tauri_command_permissions.py",
    "markdown": f"{BACKEND} --test text_import imports_",
    "durability": f"{BACKEND} --lib messages::",
    "storage": "mise run test:storage",
    "recovery": "mise run test:recovery",
    "toc": "node --test reader/app/tests/toc-tree.test.ts",
    "dictionary-settings": "node --test reader/app/tests/dictionary.test.ts",
    "dictionary": "mise run test:dictionary",
    "interaction": "mise run reader:check -- interaction",
    "messages": "mise run reader:check -- messages",
    "shelf": "mise run reader:check -- shelf",
    "kernel": "mise run test:kernel",
    "web-host": "node --check reader/web/app.mjs",
}
IMPORTS = ("epub", "cbz", "fb2", "kindle", "text")
for name in IMPORTS:
    CHECKS[name] = f"{BACKEND} --test {name}_import"
CHECKS["organization"] = f"{BACKEND} --test library_organization"
CHECKS["reader"] = f"{BACKEND} --test reader_slice"

RULES = {
    "README.md docs/READER-CORE.md": "markdown",
    "AGENTS.md CONTEXT.md THIRD_PARTY_NOTICES.md LICENSES/framework7-MIT.txt LICENSES/swiper-MIT.txt docs/*.md docs/*/.gitkeep .github/*.md": "",
    "scripts/verify.py scripts/tests/test_verify.py": "routes",
    ".mise.toml .gitignore scripts/tests/test_tasks.py": "tasks routes",
    "scripts/reader_checks.py scripts/reader_host.py scripts/reader_samples.py scripts/webview2.py": "tasks reader-tools host-build",
    "scripts/reader_samples.py": "markdown epub cbz-gate",
    "scripts/tests/test_reader_checks.py": "reader-tools",
    "scripts/doc_guard.py scripts/tests/test_doc_guard.py": "workflow routes",
    "scripts/recovery.py": "acl recovery",
    "scripts/reader_scope.py": "interaction messages shelf",
    "scripts/import_checks.py": "fb2-gate epub kindle",
    "scripts/android_tools.py scripts/check_apk.py": "tasks",
    "scripts/backend.py": "backend-target",
    "scripts/cargo_artifact.py": "host-build",
    "scripts/dictionary.py": "dictionary",
    "scripts/tests/test_tauri_command_permissions.py": "acl",
    "backend/atha-backend/src/messages/* backend/atha-backend/tests/message_reading.rs": "storage",
    "backend/atha-backend/src/messages/backup.rs backend/atha-backend/src/messages/schema.rs": "recovery",
    "backend/atha-backend/src/local_data.rs backend/atha-backend/tests/local_data.rs": "recovery",
    "backend/atha-backend/src/reader/library*.rs backend/atha-backend/src/reader/classification.rs": "organization recovery",
    "backend/atha-backend/src/reader/archive.rs": "epub cbz fb2",
    "backend/atha-backend/src/reader/resources.rs backend/atha-backend/src/reader/telemetry.rs": "reader",
    "backend/atha-backend/src/reader/huffcdic.rs": "kindle dictionary",
    "backend/atha-backend/src/reader/dictionary.rs backend/atha-backend/tests/dictionary_lookup.rs": "dictionary",
    "backend/atha-backend/tests/library_organization.rs": "organization",
    "backend/atha-backend/tests/reader_slice.rs": "reader",
    "reader/app/src-tauri/src/local_data_maintenance.rs": "acl recovery",
    "reader/app/src-tauri/src/message*.rs": "acl storage recovery",
    "reader/app/src/lib/data/library-*.ts reader/app/src/library.ts": "shelf recovery",
    "reader/app/src/shelf-*.ts": "shelf",
    "reader/app/src/message*.ts reader/app/src/lib/data/message*.ts reader/app/src/lib/data/note*.ts": "messages kernel",
    "reader/app/src/lib/data/snapshot.ts reader/app/src/lib/data/demo-seed.ts": "messages kernel",
    "reader/app/src/lib/engine/*.ts reader/app/src/styles/*.css reader/app/src/lib/data/reader-application-preferences.ts": "kernel",
    "reader/app/src/dictionary.ts": "dictionary-settings",
    "reader/app/src/lib/data/toc-tree.ts": "toc",
    "reader/app/src/lib/types.ts reader/app/src/vite-env.d.ts reader/app/src/lib/data/runtime.ts": "kernel",
    "reader/app/src/lib/data/reader-launch.ts reader/app/src/route.ts": "kernel",
    "reader/web/app.mjs": "web-host",
    "reader/web/annotations.mjs": "kernel",
    "backend/atha-backend/src/reader/source.rs": "epub fb2 text cbz kindle dictionary",
    "reader/app/index.html reader/app/src/main.ts reader/app/src/*.svelte reader/app/src/styles/app.css reader/app/src/app/*.ts reader/app/src/shared/*.ts reader/app/src/features/shelf/*.ts reader/app/src/features/reader/*.ts": "shelf kernel",
    "reader/app/package.json reader/app/pnpm-lock.yaml reader/app/tests/shelf.browser.mjs": "shelf kernel",
    "reader/app/tests/kernel.* reader/app/public/demo/* reader/app/vite.config.ts": "kernel",
    "reader/web/interaction.mjs reader/web/navigation.mjs reader/web/pagination.mjs": "interaction kernel",
    "reader/web/conversations.mjs reader/web/message-store.mjs reader/web/annotation-store.mjs": "messages kernel",
    "reader/web/content.mjs reader/web/locator.mjs reader/web/bookmarks.mjs reader/web/reader-themes.mjs": "kernel",
    "reader/web/preferences.mjs reader/web/style-module-package.mjs reader/web/user-stylesheet.mjs": "kernel",
    "reader/web/reader-state.mjs reader/web/search.mjs reader/web/session.mjs": "kernel",
}
for name in IMPORTS:
    RULES[
        f"backend/atha-backend/src/reader/{name}.rs backend/atha-backend/src/reader/{name}/* backend/atha-backend/tests/{name}_import.rs"
    ] = name


def changes(base):
    revision = git_output("merge-base", commit(base), "HEAD").decode().strip()
    tracked = git_output("diff", "--name-only", "--no-renames", "-z", revision, "--")
    new = git_output("ls-files", "--others", "--exclude-standard", "-z")
    paths = sorted(set(os.fsdecode(tracked + new).split("\0")) - {""})
    return revision, paths, os.fsdecode(new).split("\0")[:-1]


def plan(paths):
    scopes = set()
    tests = set()
    gaps = []
    for path in paths:
        matched = False
        for patterns, targets in RULES.items():
            if any(fnmatchcase(path, pattern) for pattern in patterns.split()):
                scopes.update(targets.split())
                matched = True
        if (
            path.startswith(("scripts/", "env/"))
            and path.endswith((".sh", ".ps1", ".jq"))
            and not Path(path).exists()
        ):
            scopes.add("tasks")
            matched = True
        if path.endswith(".rs"):
            scopes.add("format")
        if path.startswith("reader/app/") and path.endswith(".ts"):
            scopes.add("types")
        if path.endswith(("/Cargo.toml", "Cargo.lock")) or path == "Cargo.toml":
            scopes.add("workspace")
        if path.startswith("reader/app/src-tauri/"):
            scopes.add("acl")
        if path.startswith(("reader/web/", "reader/app/tests/")) and path.endswith(
            (".test.mjs", ".test.ts")
        ):
            matched = Path(path).is_file()
            if matched:
                tests.add(path)
        if (
            path.startswith("reader/web/")
            and path.endswith(".mjs")
            and not path.endswith(".test.mjs")
        ):
            sibling = Path(path).with_suffix(".test.mjs")
            if sibling.is_file() and path not in {
                "reader/web/interaction.mjs",
                "reader/web/navigation.mjs",
                "reader/web/conversations.mjs",
                "reader/web/message-store.mjs",
            }:
                tests.add(str(sibling))
        if not matched:
            gaps.append(path)
    if "cbz-gate" in scopes:
        scopes.discard("cbz")
    if "recovery" in scopes:
        tests.difference_update(
            {
                "reader/app/tests/library.test.ts",
                "reader/app/tests/library-maintenance.test.ts",
            }
        )
    if scopes & {"interaction", "messages", "shelf", "recovery"}:
        scopes.discard("types")
    if "text" in scopes:
        scopes.discard("markdown")
    if "storage" in scopes and "recovery" in scopes:
        scopes.remove("storage")
        scopes.add("durability")
    commands = [cmd.split() for name, cmd in CHECKS.items() if name in scopes]
    if tests:
        commands.append(["node", "--test", *sorted(tests)])
    return commands, gaps


def main():
    parser = argparse.ArgumentParser(description="按本地 Git 差异选择 Atha 专项检查")
    parser.add_argument("--base", default="main", help="比较基准，默认本地 main")
    parser.add_argument("--plan", action="store_true", help="只列出计划和未覆盖文件")
    args = parser.parse_args()
    os.chdir(ROOT)
    try:
        revision, paths, new = changes(args.base)
    except subprocess.CalledProcessError:
        parser.error("无法确定共同祖先，请检查 --base 和本地 Git 历史")
    if not paths:
        print("没有变更，未执行检查。")
        return 0
    commands, gaps = plan(paths)
    commands.insert(0, ["git", "diff", "--check", revision, "--"])
    for path in new:
        commands.append(
            ["git", "diff", "--no-index", "--check", "--", os.devnull, path]
        )
    print(f"基准 {revision[:10]} → 工作区，{len(paths)} 个文件")
    for command in commands:
        print("  " + shlex.join(command))
    for path in gaps:
        print(f"待人工判断：{path!r}")
    if any(path.startswith("reader/") for path in paths):
        print("范围：本地验证，未覆盖目标平台 WebView、安装和真机操作。")
    if any(
        path.endswith(
            (
                "reader_checks.py",
                "reader_host.py",
                "reader_samples.py",
                "webview2.py",
                "check_apk.py",
                "android_tools.py",
            )
        )
        for path in paths
    ):
        print(
            "平台脚本仅检查本地任务和可用的构建路径，WebView2、APK 和真机需单独验收。"
        )
    if args.plan:
        return 2 if gaps else 0
    failed = []
    for command in commands:
        label = shlex.join(command)
        print(f"执行：{label}", flush=True)
        try:
            result = subprocess.run(
                [
                    sys.executable
                    if command[0] == "python"
                    else shutil.which(command[0]) or command[0],
                    *command[1:],
                ],
                check=False,
                stdout=subprocess.DEVNULL
                if command[:2] == ["cargo", "metadata"]
                else None,
            )
        except OSError as error:
            print(error, file=sys.stderr)
            failed.append(label)
            continue
        if "--no-index" in command and result.returncode == 1:
            continue
        if result.returncode:
            failed.append(label)
    print(
        f"本地检查：通过 {len(commands) - len(failed)}，失败 {len(failed)}，待人工判断 {len(gaps)} 个文件。"
    )
    for label in failed:
        print(f"失败：{label}")
    if failed:
        return 1
    return 2 if gaps else 0


if __name__ == "__main__":
    sys.exit(main())
