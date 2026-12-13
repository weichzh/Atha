import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--private-fixtures", type=Path)
    fixtures = parser.parse_args().private_fixtures
    if fixtures and not fixtures.is_dir():
        parser.error("私有样本目录不可用")
    os.environ.pop("ATHA_PRIVATE_DICTIONARY_ROOT", None)
    pnpm = shutil.which("pnpm") or "pnpm"
    backend = ["cargo", "test", "--locked", "-p", "atha-backend"]
    for command in (
        [sys.executable, "scripts/tests/test_tauri_command_permissions.py"],
        [
            "cargo",
            "fmt",
            "-p",
            "atha-backend",
            "-p",
            "atha-reader-app",
            "--",
            "--check",
        ],
        [*backend, "--test", "local_data"],
        [*backend, "--lib", "local_data::tests::"],
        [*backend, "--test", "message_reading"],
        [
            "node",
            "--test",
            "reader/app/tests/library.test.ts",
            "reader/app/tests/library-maintenance.test.ts",
        ],
        [pnpm, "--dir", "reader/app", "check"],
        [pnpm, "--dir", "reader/app", "build"],
        ["cargo", "test", "--locked", "-p", "atha-reader-app"],
    ):
        subprocess.run(command, check=True)
    if fixtures:
        subprocess.run(
            [
                *backend,
                "--test",
                "local_data",
                "private_dictionary_round_trip_stays_content_free",
                "--",
                "--exact",
            ],
            env={**os.environ, "ATHA_PRIVATE_DICTIONARY_ROOT": str(fixtures.resolve())},
            check=True,
        )
        print("local_data_private_dictionary=true")
    print("local_data_gate=true")


if __name__ == "__main__":
    main()
