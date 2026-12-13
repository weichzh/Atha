import argparse
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def git_output(*args: str) -> bytes:
    return subprocess.check_output(["git", *args], cwd=ROOT)


def commit(ref: str) -> str:
    oid = git_output("rev-parse", "--verify", "--end-of-options", f"{ref}^{{commit}}")
    return oid.decode("ascii").strip()


def main() -> int:
    parser = argparse.ArgumentParser(description="检查工作树或候选提交的 Git 差异。")
    parser.add_argument("--base", help="与目标分支的共同祖先比较，要求工作树干净")
    parser.add_argument("--kind", choices=("fast", "change"), help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.kind and args.base is None:
        parser.error("--kind requires --base")

    for script in (ROOT / "scripts").glob("*.sh"):
        if re.search(
            r"pwsh|powershell|[.]ps1", script.read_text(encoding="utf-8"), re.IGNORECASE
        ):
            print(f"{script.name} 不应从 Bash 调用 PowerShell")
            return 1

    revision = "HEAD"
    if args.base is not None:
        if git_output("status", "--porcelain=v1", "-z", "--untracked-files=all"):
            parser.error("committed-diff mode needs a clean worktree")
        try:
            revision = f"{commit(args.base)}...{commit('HEAD')}"
        except subprocess.CalledProcessError:
            parser.error("cannot compare the specified base with HEAD")

    result = subprocess.run(
        ["git", "diff", "--check", revision, "--"], check=False, cwd=ROOT
    )
    if result.returncode:
        return 1 if args.base is not None else result.returncode
    print("diff: ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
