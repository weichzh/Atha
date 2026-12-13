import json
import os
import subprocess
from pathlib import Path


def executable(target, arguments, environment):
    output = subprocess.check_output(
        ["cargo", *arguments, "--message-format=json-render-diagnostics"],
        env=environment,
    )
    paths = {
        item["executable"]
        for item in map(json.loads, output.splitlines())
        if item["reason"] == "compiler-artifact"
        and item["target"]["name"] == target
        and item.get("executable")
    }
    if len(paths) != 1 or not Path(next(iter(paths))).is_file():
        raise SystemExit(f"Cargo 未返回唯一可执行文件 {target}")
    return paths.pop()


def reader_host():
    host = "atha-reader-host"
    return executable(host, ["build", "--locked", "-p", host], os.environ)


if __name__ == "__main__":
    print(reader_host())
