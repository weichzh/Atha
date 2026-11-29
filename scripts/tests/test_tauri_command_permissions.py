"""Check the app-owned Tauri IPC table before building native packages."""

import re
import tomllib
import unittest
from pathlib import Path


TAURI = Path(__file__).resolve().parents[2] / "reader/app/src-tauri"


class TauriCommandPermissions(unittest.TestCase):
    def test_registered_commands_match_permission_allowlists(self):
        source = (TAURI / "src/lib.rs").read_text()
        handler = re.search(r"tauri::generate_handler!\[\n(.*?)\n\s*\]\)", source, re.S)
        self.assertIsNotNone(handler, "cannot locate the Tauri command handler table")
        registered = set(re.findall(r"^\s+(?:\w+::)+(\w+),?\s*$", handler[1], re.M))
        configured = tomllib.loads((TAURI / "permissions/reader.toml").read_text())
        allowed = {
            command
            for permission in configured["permission"]
            for command in permission.get("commands", {}).get("allow", [])
        }
        self.assertEqual(registered, allowed, "registered IPC and capability commands differ")


if __name__ == "__main__":
    unittest.main()
