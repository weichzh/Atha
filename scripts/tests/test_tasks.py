import os
import re
import shutil
import subprocess
import tomllib
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class TaskTests(unittest.TestCase):
    def test_task_entrypoints(self):
        tasks = tomllib.loads((ROOT / ".mise.toml").read_text(encoding="utf-8"))[
            "tasks"
        ]
        for entry in (
            "check",
            "check:docs",
            "verify",
            "test:messages",
            "test:memory",
            "test:fb2",
            "bench:kindle",
            "test:reader-tools",
            "windows:reader",
            "windows:slice",
            "windows:text",
            "windows:epub",
            "windows:cbz",
        ):
            self.assertIn(entry, tasks)
        for name, task in tasks.items():
            commands = task["run"]
            for command in [commands] if isinstance(commands, str) else commands:
                with self.subTest(task=name, command=command):
                    self.assertNotRegex(
                        command, r"(?i)\b(?:bash|pwsh|powershell)\b|\.(?:ps1|sh)\b"
                    )
                    for script in re.findall(r"\bscripts/[\w./-]+", command):
                        self.assertTrue((ROOT / script).is_file(), script)

    def test_invalid_arguments_stop_before_validation(self):
        for task, args, expected in (
            ("windows:reader", ["-Scenario", "Sample"], "--sample-id"),
            (
                "windows:reader",
                ["--scenario", "memory", "--sample-id", "book"],
                "仅用于",
            ),
            (
                "windows:text",
                ["-BackendOnly", "-PreparedMarkdownBookRoot", "book"],
                "不接受",
            ),
            ("windows:slice", ["-VerifyImportOnly"], "需要 --manifest"),
            ("reader:check", ["missing"], "invalid choice"),
            ("test:dictionary", ["--verify-android"], "--private-fixtures"),
            ("test:backend", ["bad name"], "集成测试目标"),
            ("check:apk", [], "--apk"),
            ("test:epub", [], "--epub"),
            ("test:recovery", ["--private-fixtures", "Cargo.toml"], "样本目录"),
        ):
            with self.subTest(task=task):
                result = subprocess.run(
                    [shutil.which("mise") or "mise", "run", task, "--", *args],
                    check=False,
                    cwd=ROOT,
                    capture_output=True,
                    encoding="utf-8",
                    env={**os.environ, "NO_COLOR": "1"},
                )
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(expected, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
