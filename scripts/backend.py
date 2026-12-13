import argparse
import os
import re
import subprocess


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("target")
    target = parser.parse_args().target
    if not re.fullmatch(r"[\w][\w-]*", target):
        parser.error("请指定一个集成测试目标")
    os.environ.pop("ATHA_PRIVATE_DICTIONARY_ROOT", None)
    args = ["--locked", "-p", "atha-backend", "--test", target]
    subprocess.run(["cargo", "fmt", "--all", "--check"], check=True)
    subprocess.run(["cargo", "clippy", *args, "--", "-D", "warnings"], check=True)
    subprocess.run(["cargo", "test", *args], check=True)
    subprocess.run(
        ["cargo", "doc", "--locked", "-p", "atha-backend", "--no-deps"],
        env={**os.environ, "RUSTDOCFLAGS": "-D warnings"},
        check=True,
    )


if __name__ == "__main__":
    main()
