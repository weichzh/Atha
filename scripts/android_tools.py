import os
import shutil
from pathlib import Path


def latest(directory):
    versions = [
        p
        for p in directory.glob("*")
        if p.is_dir() and all(part.isdigit() for part in p.name.split("."))
    ]
    if not versions:
        raise SystemExit(f"未找到可用版本 {directory}")
    return max(versions, key=lambda path: tuple(map(int, path.name.split("."))))


def tool(name):
    sdk = os.getenv("ANDROID_HOME") or os.getenv("ANDROID_SDK_ROOT")
    ndk = os.getenv("ANDROID_NDK_HOME") or os.getenv("NDK_HOME")
    version = os.getenv("ATHA_ANDROID_BUILD_TOOLS_VERSION")
    if name == "adb":
        directories = [Path(sdk) / "platform-tools"] if sdk else []
    elif name in ("apksigner", "aapt2", "zipalign"):
        directories = []
        if sdk:
            base = Path(sdk) / "build-tools"
            directories = [base / version if version else latest(base)]
    else:
        if not ndk and not sdk:
            directories = []
        else:
            root = Path(ndk) if ndk else latest(Path(sdk) / "ndk")
            directories = list(root.glob("toolchains/llvm/prebuilt/*/bin"))
    matches = [
        file
        for directory in directories
        if (file := shutil.which(name, path=str(directory)))
    ]
    if len(matches) == 1:
        return matches[0]
    if not matches and not directories and (file := shutil.which(name)):
        return file
    raise SystemExit(f"无法定位唯一的 Android 工具 {name}，请检查 SDK、NDK 或 PATH")
