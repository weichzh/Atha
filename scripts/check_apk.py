import argparse
import hashlib
import re
import subprocess
import zipfile
from pathlib import Path

from android_tools import tool

PACKAGE = "com.atha.reader"


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def verify_activity(tree, launch):
    matches = []
    for element in re.split(r"(?m)^\s*E:\s+", tree):
        if not element.startswith("activity "):
            continue
        name = re.search(r':name\(0x01010003\)="([^"]+)"', element)
        if not name:
            continue
        activity = name[1]
        if activity.startswith(".") or "." not in activity:
            activity = PACKAGE + "." + activity.lstrip(".")
        if activity == launch:
            matches.append(element)
    require(
        len(matches) == 1
        and re.search(r"(?m):windowSoftInputMode\(0x0101022b\)=0x0*10\s*$", matches[0]),
        "启动 Activity 必须启用 adjustResize",
    )


def verify(apk):
    require(apk.is_file(), "找不到 APK")
    aapt = tool("aapt2")
    badging = subprocess.check_output([aapt, "dump", "badging", apk], encoding="utf-8")
    require(
        re.search(rf"(?m)^package: name='{re.escape(PACKAGE)}'", badging),
        "应用包名不匹配",
    )
    launch = re.search(r"(?m)^launchable-activity: name='([^']+)'", badging)
    require(launch and launch[1].startswith(PACKAGE + "."), "启动 Activity 不匹配")
    tree = subprocess.check_output(
        [aapt, "dump", "xmltree", "--file", "AndroidManifest.xml", apk],
        encoding="utf-8",
    )
    verify_activity(tree, launch[1])
    for expected in (
        "minSdkVersion:'26'",
        "targetSdkVersion:'36'",
        "native-code: 'arm64-v8a'",
    ):
        require(expected in badging.splitlines(), f"缺少 {expected}")
    for permission in (
        "READ_EXTERNAL_STORAGE",
        "WRITE_EXTERNAL_STORAGE",
        "MANAGE_EXTERNAL_STORAGE",
        "MANAGE_MEDIA",
        "ACCESS_MEDIA_LOCATION",
        "READ_MEDIA_AUDIO",
        "READ_MEDIA_IMAGES",
        "READ_MEDIA_VIDEO",
    ):
        require(
            "android.permission." + permission not in badging,
            f"禁止的存储权限 {permission}",
        )
    subprocess.run([tool("zipalign"), "-c", "-P", "16", "4", apk], check=True)
    signatures = subprocess.check_output(
        [tool("apksigner"), "verify", "--verbose", "--print-certs", apk],
        encoding="utf-8",
    )
    for version in ("v2", "v3"):
        require(
            f"Verified using {version} scheme (APK Signature Scheme {version}): true"
            in signatures.splitlines(),
            f"APK {version} 签名验证失败",
        )
    digest = re.search(
        r"(?m)^(?:Signer #1|V[0-9.]+ Signer:) certificate SHA-256 digest: ([0-9a-fA-F]{64})$",
        signatures,
    )
    require(digest, "缺少证书摘要")
    readelf = tool("llvm-readelf")
    with zipfile.ZipFile(apk) as archive:
        libraries = [
            entry
            for entry in archive.infolist()
            if re.fullmatch(r"lib/arm64-v8a/[^/]+\.so", entry.filename)
        ]
        require(libraries, "缺少 arm64-v8a 动态库")
        for lib in libraries:
            headers = subprocess.check_output(
                [readelf, "-lW", "-"], input=archive.read(lib)
            ).splitlines()
            loads = [
                line.split()[-1]
                for line in headers
                if line.lstrip().startswith(b"LOAD ")
            ]
            require(set(loads) == {b"0x4000"}, f"ELF 对齐不匹配 {lib.filename}")
    with apk.open("rb") as stream:
        checksum = hashlib.file_digest(stream, "sha256").hexdigest()
    print(
        f"verified=true\napk_sha256={checksum}\ncertificate_sha256={digest[1]}\nzipaligned_16k=true\nelf_aligned_16k=true"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apk", required=True, type=Path)
    verify(parser.parse_args().apk.resolve())
