import argparse
import json
import os
import subprocess
import tempfile
import uuid
from pathlib import Path

from android_tools import tool
from cargo_artifact import executable

TEST = ["test", "--locked", "-p", "atha-backend"]
SUITE = "reader::dictionary::tests::"
BENCH = SUITE + "private_dictionary_benchmark"


def private_run(command, env):
    result = subprocess.run(
        command, check=False, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT
    )
    if result.returncode or b"1 passed" not in result.stdout:
        raise SystemExit("私有词典检查未通过，已隐藏测试输出")
    return result.stdout


def check_budget(output):
    prefix = b"dictionary_benchmark="
    rows = [
        line[len(prefix) :] for line in output.splitlines() if line.startswith(prefix)
    ]
    if len(rows) != 1:
        raise SystemExit("缺少唯一的词典性能结果")
    data = json.loads(rows[0])
    limits = {
        f"{kind}_{state}_lookup_p95_us": limit
        for kind in ("kindle", "mdict", "mdd")
        for state, limit in (("cold", 500000), ("hot", 100000))
    }
    limits["peak_rss_kib"] = 65536
    if (
        any(
            type(data.get(k)) is not int or not 0 <= data[k] <= v
            for k, v in limits.items()
        )
        or not data["peak_rss_kib"]
    ):
        raise SystemExit("词典性能数据缺失或超过预算")
    print(
        "dictionary_benchmark="
        + json.dumps({k: v for k, v in data.items() if type(v) is int})
    )


def android(device, env):
    adb = tool("adb")

    def query(*args):
        return subprocess.check_output([adb, "-s", device, *args], text=True).strip()

    devices = subprocess.check_output([adb, "devices"], text=True).splitlines()
    if sum(row.split() == [device, "device"] for row in devices) != 1:
        raise SystemExit("指定设备不可用")
    model, abi, emulated = [
        query("shell", "getprop", key)
        for key in ("ro.product.model", "ro.product.cpu.abi", "ro.kernel.qemu")
    ]
    if model != "PCT-AL10" or abi != "arm64-v8a" or emulated == "1":
        raise SystemExit("需要 PCT-AL10 arm64 真机")
    target = "aarch64-linux-android"
    linker = tool(f"{target}26-clang")
    build = {
        **os.environ,
        "CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER": linker,
        "CC_aarch64_linux_android": linker,
        "AR_aarch64_linux_android": tool("llvm-ar"),
    }
    binary = executable(
        "atha_backend",
        [*TEST, "--release", "--target", target, "--lib", "--no-run"],
        build,
    )
    with tempfile.TemporaryDirectory(dir=".tmp") as directory:
        stage = Path(directory).resolve()
        private_run(
            [
                "cargo",
                *TEST,
                SUITE + "stage_private_dictionary_android_fixtures",
                "--lib",
                "--",
                "--ignored",
                "--exact",
            ],
            {**env, "ATHA_DICTIONARY_ANDROID_STAGE_ROOT": str(stage)},
        )
        remote = "/data/local/tmp/atha-dictionary-" + uuid.uuid4().hex
        query("shell", "mkdir", remote)
        try:
            query("shell", "mkdir", remote + "/fixtures", remote + "/work")
            query("push", str(stage) + "/.", remote + "/fixtures")
            query("push", binary, remote + "/benchmark")
            query("shell", "chmod", "700", remote + "/benchmark")
            output = private_run(
                [
                    adb,
                    "-s",
                    device,
                    "shell",
                    "env",
                    f"ATHA_PRIVATE_DICTIONARY_ROOT={remote}/fixtures",
                    f"ATHA_DICTIONARY_BENCHMARK_ROOT={remote}/work",
                    remote + "/benchmark",
                    BENCH,
                    "--ignored",
                    "--exact",
                    "--nocapture",
                ],
                os.environ,
            )
            check_budget(output)
        finally:
            query("shell", "rm", "-rf", remote)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--private-fixtures", type=Path)
    parser.add_argument("--verify-android", action="store_true")
    parser.add_argument("--device")
    args = parser.parse_args()
    if (
        args.verify_android != bool(args.device)
        or args.verify_android
        and not args.private_fixtures
    ):
        parser.error(
            "真机验证须同时指定 --verify-android、--device 和 --private-fixtures"
        )
    for key in (
        "ATHA_PRIVATE_DICTIONARY_ROOT",
        "ATHA_DICTIONARY_BENCHMARK_ROOT",
        "ATHA_DICTIONARY_ANDROID_STAGE_ROOT",
    ):
        os.environ.pop(key, None)
    if (
        args.private_fixtures
        and not (args.private_fixtures / "dictionary-english-output.json").is_file()
    ):
        parser.error("私有词典样本清单不可用")
    subprocess.run(["node", "--test", "reader/web/annotations.test.mjs"], check=True)
    subprocess.run(["cargo", *TEST, "--test", "dictionary_lookup"], check=True)
    subprocess.run(["cargo", *TEST, "reader::dictionary", "--lib"], check=True)
    print("dictionary_public=true")
    if not args.private_fixtures:
        return
    env = {
        **os.environ,
        "ATHA_PRIVATE_DICTIONARY_ROOT": str(args.private_fixtures.resolve()),
    }
    cargo = ["cargo", *TEST, "--release"]
    private_run(
        [
            *cargo,
            "--test",
            "dictionary_lookup",
            "private_mdict_sample_imports_and_looks_up_without_content_artifacts",
            "--",
            "--exact",
        ],
        env,
    )
    for name in (
        "private_kindle_sample_supports_sparse_exact_lookup",
        "private_english_dictionary_outputs_are_substantive",
    ):
        private_run([*cargo, "--lib", SUITE + name, "--", "--exact"], env)
    Path(".tmp").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=".tmp") as root:
        output = private_run(
            [*cargo, BENCH, "--lib", "--", "--ignored", "--exact", "--nocapture"],
            {
                **env,
                "ATHA_DICTIONARY_BENCHMARK_ROOT": str(
                    Path(root).resolve() / "benchmark"
                ),
            },
        )
        check_budget(output)
    print("dictionary_private=true")
    if args.verify_android:
        android(args.device, env)


if __name__ == "__main__":
    main()
