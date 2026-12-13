#!/usr/bin/env python3
"""Measure the public synthetic shelf with a release backend."""

import argparse
import ctypes
import json
import mmap
import os
import re
import subprocess
from pathlib import Path

PROFILE = "com.atha.reader"
MARKER = ".atha-shelf-benchmark-v1"
USER_DATA = ("Library", "ImportedBooks", "SourceBooks", "BookOrganization")


def fixture_root(path):
    root = Path(path).resolve(strict=True)
    marker = root / MARKER
    if marker.is_symlink() or not re.fullmatch(r"[a-f0-9]{64}", marker.read_text()):
        raise ValueError("use the synthetic fixture created by shelf_benchmark seed")
    return root


def prepare_file_cache(profile, state):
    """Target only fixture file pages. Directory/inode caches and other processes are untouched."""
    libc = ctypes.CDLL(None, use_errno=True)
    libc.mincore.argtypes = (ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p)
    resident = total = 0
    for directory in USER_DATA:
        for path in (profile / directory).rglob("*"):
            if path.is_symlink() or not path.is_file():
                continue
            with path.open("rb") as file:
                size = os.fstat(file.fileno()).st_size
                if not size:
                    continue
                if state == "warm":
                    file.read()
                else:
                    os.fsync(file.fileno())
                    os.posix_fadvise(file.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)
                pages = (size + mmap.PAGESIZE - 1) // mmap.PAGESIZE
                result = (ctypes.c_ubyte * pages)()
                # ACCESS_COPY allows taking the address without faulting in a page.
                with mmap.mmap(file.fileno(), size, access=mmap.ACCESS_COPY) as mapping:
                    probe = ctypes.c_char.from_buffer(mapping)
                    try:
                        if libc.mincore(ctypes.addressof(probe), size, result) != 0:
                            raise OSError(
                                ctypes.get_errno(), f"mincore failed for {path}"
                            )
                    finally:
                        del probe
                total += pages
                resident += sum(page & 1 for page in result)
    if (
        not total
        or (state == "warm" and resident != total)
        or (state == "evicted" and resident != 0)
    ):
        raise RuntimeError(
            f"unexpected {state} fixture file residency: {resident}/{total}"
        )
    return {"fixture_resident_pages": resident, "fixture_total_pages": total}


def output(sample):
    print(json.dumps(sample, ensure_ascii=False), flush=True)


def candidates(args, sample):
    pair = [("after", args.binary)]
    if args.baseline:
        pair.insert(0, ("before", args.baseline))
    return pair if sample % 2 == 0 else reversed(pair)


def backend(args, fixture):
    for i in range(args.samples):
        for cache in ("evicted", "warm"):
            for phase in ("startup", "return") if cache == "warm" else ("startup",):
                for candidate, binary in candidates(args, i):
                    residency = prepare_file_cache(fixture / PROFILE, cache)
                    result = subprocess.check_output(
                        [binary, phase, fixture], text=True
                    )
                    output(
                        {
                            "sample": i + 1,
                            "candidate": candidate,
                            "file_cache": cache,
                            **residency,
                            **json.loads(result),
                        }
                    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["backend"])
    parser.add_argument("binary", type=lambda path: Path(path).resolve(strict=True))
    parser.add_argument("fixture", type=fixture_root)
    parser.add_argument(
        "--baseline",
        type=lambda path: Path(path).resolve(strict=True),
        help="interleave a second binary as the before candidate",
    )
    parser.add_argument("--samples", type=int, default=10)
    args = parser.parse_args()
    if args.samples < 1:
        parser.error("sample count must be positive")
    backend(args, args.fixture)


if __name__ == "__main__":
    main()
