import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1]
READER = "reader/app/layout.ts"
DOC = "docs/notes.md"


class DocGuardTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="atha-doc-guard-")
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / "repo with spaces"
        self.root.mkdir()
        self.env = {
            **{
                key: value
                for key, value in os.environ.items()
                if not key.startswith("GIT_")
            },
            "LC_ALL": "C",
            "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_AUTHOR_NAME": "Fixture",
            "GIT_AUTHOR_EMAIL": "fixture@example.invalid",
            "GIT_COMMITTER_NAME": "Fixture",
            "GIT_COMMITTER_EMAIL": "fixture@example.invalid",
        }
        (self.root / "scripts").mkdir()
        shutil.copyfile(SCRIPTS / "doc_guard.py", self.root / "scripts/doc_guard.py")
        self.git("init", "-q", "--template=")
        self.write(".gitignore", "/artifacts/local/\n")
        self.write(READER, "export const layout = 1;\n")
        self.write(DOC, "# Notes\n")
        self.commit("fixture base")
        self.git("branch", "fixture-base")

    def command(self, *args):
        return subprocess.run(
            args,
            check=False,
            cwd=self.root,
            env=self.env,
            capture_output=True,
            encoding="utf-8",
        )

    def git(self, *args):
        result = self.command("git", *args)
        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)
        return result.stdout

    def write(self, path, contents):
        file = self.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(contents, encoding="utf-8")

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-qm", message)

    def expect(self, command, code, message):
        result = self.command(*command)
        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, code, output)
        self.assertIn(message, output)
        return output

    def guard(self, *args, code=0, message):
        return self.expect(
            (sys.executable, "scripts/doc_guard.py", *args), code, message
        )

    def test_code_without_documentation(self):
        self.write(READER, "export const layout = 2;\n")
        self.write(
            "reader/spaced 名称.ts"
            if os.name == "nt"
            else "reader/spaced 名称 -> not a rename\n.ts",
            "export const a = 1;\n",
        )
        self.expect((sys.executable, "scripts/doc_guard.py"), 0, "diff: ok")
        self.commit("reader change")
        self.write("artifacts/local/ignored.log", "local evidence\n")
        for args in [(), ("--kind", "fast"), ("--kind", "change")]:
            with self.subTest(args=args):
                self.expect(
                    (
                        sys.executable,
                        "scripts/doc_guard.py",
                        "--base",
                        "fixture-base",
                        *args,
                    ),
                    0,
                    "diff: ok",
                )

    def test_free_form_notes_without_metadata_or_line_limits(self):
        self.write("docs/ACTIVE.md", "# Handoff\n" + "A note.\n" * 420)
        self.write("docs/changes/example.md", "A decision.\n")
        self.commit("notes")
        self.expect(
            (sys.executable, "scripts/doc_guard.py", "--base", "fixture-base"),
            0,
            "diff: ok",
        )

    def test_legacy_kind_cannot_silently_check_the_worktree(self):
        self.guard("--kind", "fast", code=2, message="--kind requires --base")

    def test_invalid_base_is_rejected(self):
        self.guard("--base", "missing", code=2, message="cannot compare")

    def test_shell_platform_boundary(self):
        self.write("scripts/check-platform.sh", "pwsh ./test.ps1\n")
        self.expect((sys.executable, "scripts/doc_guard.py"), 1, "check-platform.sh")

    def test_dirty_candidate_rejects_unstaged_staged_and_untracked_files(self):
        self.write(DOC, "# Revised notes\n")
        self.guard("--base", "fixture-base", code=2, message="needs a clean worktree")
        self.git("add", DOC)
        self.guard("--base", "fixture-base", code=2, message="needs a clean worktree")
        self.commit("pure docs")
        self.write("docs/untracked.md", "untracked\n")
        self.guard("--base", "fixture-base", code=2, message="needs a clean worktree")

    def test_committed_whitespace_uses_pr_merge_base(self):
        self.git("switch", "-qc", "candidate")
        self.write(DOC, "# Candidate with trailing space \n")
        self.commit("candidate")
        self.git("switch", "-qc", "target", "fixture-base")
        self.write(DOC, "# Candidate with trailing space \n")
        self.commit("target advanced independently")
        self.git("switch", "-q", "candidate")
        self.assertEqual(self.git("status", "--porcelain"), "")
        self.git("diff", "--check")
        self.git("diff", "--check", "target", "HEAD")
        self.expect(
            (sys.executable, "scripts/doc_guard.py", "--base", "target"),
            1,
            "docs/notes.md:1: trailing whitespace.",
        )

    def test_workflow_without_base_checks_worktree_whitespace(self):
        self.write(DOC, "# Worktree with trailing space \n")
        self.expect(
            (sys.executable, "scripts/doc_guard.py"),
            2,
            "docs/notes.md:1: trailing whitespace.",
        )
        self.git("add", DOC)
        self.expect(
            (sys.executable, "scripts/doc_guard.py"),
            2,
            "docs/notes.md:1: trailing whitespace.",
        )


if __name__ == "__main__":
    unittest.main()
