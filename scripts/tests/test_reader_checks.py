import csv
import os
import sys
import tempfile
import time
import unittest
import zipfile
from pathlib import Path

import psutil
from export_reader_sample import export_book_sample, fixture_output, sha256
from reader_host import MANIFEST, checked, prepared, running, summarize
from reader_samples import validate_sample
from webview2 import snapshot


class ReaderChecks(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory(prefix="阅读 验证 ")
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)

    def test_export_and_validate(self):
        source = self.root / "书.epub"
        entries = ["a.xhtml", "b.xhtml"]
        with zipfile.ZipFile(source, "w") as book:
            for name in entries:
                book.writestr(
                    name,
                    f'<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>{name}</h1><pre><code>sample</code></pre></body></html>',
                )
        export_book_sample(self.root, source, entries, "book")
        root = fixture_output(self.root, "book")
        sample = {
            "manifest": MANIFEST,
            "contentVersion": sha256(source),
            "entry": entries[0],
            "expectedSections": 2,
            "exportEntries": entries,
            "sectionContains": entries,
            "contains": entries[0],
            "excludes": entries[1:],
            "requireFormulas": False,
            "requireCodeBlock": True,
        }
        validate_sample(root, sample)
        self.assertEqual(prepared(root, None, MANIFEST)[-1], MANIFEST)
        with self.assertRaises(SystemExit):
            prepared(root, "../../../书.epub", None)
        with self.assertRaises(SystemExit):
            validate_sample(root, dict(sample, exportEntries=entries[::-1]))

    def test_process_tree(self):
        marker = self.root / "pid"
        script = "import subprocess,sys,pathlib; child=subprocess.Popen([sys.executable,'-c','import time; time.sleep(30)']); pathlib.Path(sys.argv[1]).write_text(str(child.pid)); child.wait()"
        with running(
            [sys.executable, "-c", script, marker], os.environ, False
        ) as process:
            deadline = time.monotonic() + 5
            while (
                not marker.exists() or not marker.stat().st_size
            ) and time.monotonic() < deadline:
                time.sleep(0.02)
            child = psutil.Process(int(marker.read_text()))
            count, rss = snapshot(process)
            self.assertGreaterEqual(count, 2)
            self.assertGreater(rss, 0)
        self.assertIsNotNone(process.poll())
        self.assertFalse(child.is_running())

    def test_timeout_and_failure(self):
        with self.assertRaisesRegex(SystemExit, "超时"):
            checked(
                [sys.executable, "-c", "import time; time.sleep(30)"],
                os.environ,
                0.2,
                True,
            )
        with self.assertRaisesRegex(SystemExit, "退出码 4"):
            checked([sys.executable, "-c", "raise SystemExit(4)"], os.environ, 5, False)

    def test_benchmark_profiles(self):
        for sample in range(1, 12):
            with (self.root / f"123-{sample}.csv").open("w", newline="") as stream:
                writer = csv.writer(stream)
                writer.writerow(["run_id", "stage", "duration_ms"])
                if sample <= 10:
                    writer.writerows(
                        [["123", "cold_start", 1600], ["123", "first_stable", sample]]
                    )
                else:
                    for _ in range(10):
                        writer.writerows(
                            [
                                ["123", "hot_open", 120],
                                ["123", "page_turn", 50],
                                ["123", "font_reflow", 150],
                            ]
                        )
        rows = summarize(self.root, "123", "default")
        self.assertEqual(rows[1]["median_ms"], "5.500")
        self.assertEqual(rows[1]["p95_ms"], "10.000")
        (self.root / "123-summary.csv").unlink()
        with self.assertRaisesRegex(SystemExit, "cold_start"):
            summarize(self.root, "123", "formula-heavy")
        (self.root / "123-summary.csv").unlink()
        (self.root / "123-1.csv").write_text("run_id,stage,duration_ms\n")
        with self.assertRaisesRegex(SystemExit, "10 次采样"):
            summarize(self.root, "123", "default")


if __name__ == "__main__":
    unittest.main()
