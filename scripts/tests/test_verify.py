import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


class VerifyTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="atha verify ")
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.env = {
            key: value
            for key, value in os.environ.items()
            if not key.startswith("GIT_")
        }
        self.env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")
        (self.root / "scripts").mkdir()
        for name in ("verify.py", "doc_guard.py"):
            shutil.copyfile(
                Path(__file__).resolve().parents[1] / name, self.root / "scripts" / name
            )
        self.git("init", "-q", "-b", "main", "--template=")
        self.write("docs/notes.md", "# 说明\n")
        self.write("reader/web/search.mjs", "export const limit = 2;\n")
        self.commit()
        self.git("switch", "-qc", "candidate")

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.root, env=self.env, check=True)

    def commit(self):
        self.git("add", "-A")
        self.git(
            "-c",
            "user.name=Atha",
            "-c",
            "user.email=test@example.invalid",
            "commit",
            "-qm",
            "test",
        )

    def write(self, path, content):
        file = self.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(content, encoding="utf-8")

    def verify(self, code, *args):
        result = subprocess.run(
            [sys.executable, "scripts/verify.py", *args],
            cwd=self.root,
            env=self.env,
            check=False,
            capture_output=True,
            text=True,
        )
        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, code, output)
        return output

    def test_branch_index_worktree_and_untracked(self):
        self.write("README.md", "# Atha\n")
        self.commit()
        self.write("reader/web/search.mjs", "export const limit = 3;\n")
        self.git("add", "reader/web/search.mjs")
        self.write("docs/READER-CORE.md", "# 阅读内核\n")
        self.write("docs/notes.md", "# 记录\n")
        self.write("reader/app/src/shelf-session.ts", "export {};\n")
        output = self.verify(0, "--plan")
        self.assertIn("5 个文件", output)
        self.assertEqual(output.count("--test text_import"), 1)
        self.assertIn("test:kernel", output)
        self.assertIn("reader:check -- shelf", output)
        self.assertNotIn("test:recovery", output)
        self.assertIn("4 个文件", self.verify(0, "--plan", "--base=HEAD"))

    def test_rename_and_uncovered_file(self):
        self.git("mv", "reader/web/search.mjs", "docs/search.md")
        self.write(
            "reader/新 文件1.rs" if os.name == "nt" else "reader/新 文件\n1.rs", ""
        )
        output = self.verify(2, "--plan")
        self.assertIn("test:kernel", output)
        self.assertIn("待人工判断", output)
        self.assertIn("cargo fmt", output)

    def test_recovery_includes_storage_without_duplicate_suite(self):
        self.write("backend/atha-backend/src/messages/backup.rs", "")
        output = self.verify(0, "--plan")
        self.assertIn("test:recovery", output)
        self.assertIn("--lib messages::", output)
        self.assertNotIn("test:storage", output)

    def test_shared_archive_and_deleted_tests(self):
        self.write("backend/atha-backend/src/reader/archive.rs", "")
        self.write("reader/web/search.test.mjs", "")
        self.commit()
        (self.root / "reader/web/search.test.mjs").unlink()
        output = self.verify(0, "--plan")
        for name in ("epub", "cbz", "fb2"):
            self.assertIn(f"--test {name}_import", output)
        self.assertNotIn("kindle_import", output)
        self.assertIn("待人工判断", self.verify(2, "--plan", "--base", "HEAD"))

    def test_untracked_whitespace(self):
        self.write("docs/new file.md", "trailing space \n")
        self.assertIn("失败 1", self.verify(1))
        self.write("docs/new file.md", "clean\n")
        self.assertIn("失败 0", self.verify(0))

    def test_real_git_result_and_invalid_base(self):
        self.assertIn("没有变更", self.verify(0))
        self.write("docs/notes.md", "bad space \n")
        self.assertIn("失败 1", self.verify(1))
        self.assertIn("无法确定共同祖先", self.verify(2, "--base=missing"))
        self.write("docs/notes.md", "clean\n")
        self.assertIn("通过 1", self.verify(0))
        self.write("unknown.txt", "new\n")
        self.assertIn("待人工判断", self.verify(2))


if __name__ == "__main__":
    unittest.main()
