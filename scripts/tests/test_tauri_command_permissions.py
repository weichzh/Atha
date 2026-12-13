import json
import re
import tomllib
import unittest
from pathlib import Path

TAURI = Path(__file__).resolve().parents[2] / "reader/app/src-tauri"


class TauriCommandPermissions(unittest.TestCase):
    def test_registered_commands_match_permission_allowlists(self):
        source = (TAURI / "src/lib.rs").read_text(encoding="utf-8")
        handler = re.search(
            r"tauri::generate_handler!\[\n(.*?)\n\s*\]\)", source, re.DOTALL
        )
        self.assertIsNotNone(handler)
        registered = re.findall(r"^\s+(?:\w+::)*(\w+),?\s*$", handler[1], re.MULTILINE)
        configured = tomllib.loads(
            (TAURI / "permissions/reader.toml").read_text(encoding="utf-8")
        )["permission"]
        groups = {
            p["identifier"]: p.get("commands", {}).get("allow", []) for p in configured
        }
        self.assertEqual(len(groups), len(configured))
        self.assertEqual(len(registered), len(set(registered)))
        self.assertCountEqual(
            registered, [name for group in groups.values() for name in group]
        )
        enabled = json.loads((TAURI / "capabilities/main.json").read_bytes())[
            "permissions"
        ]
        for key in ("allow-library-commands", "allow-message-commands"):
            self.assertIn(key, enabled)
        messages = [name for name in registered if name.startswith("message_")]
        self.assertTrue(messages)
        self.assertCountEqual(messages, groups["allow-message-commands"])
        library = groups["allow-library-commands"]
        for name in ("backup_message_store", "restore_message_store"):
            self.assertIn(f"message_maintenance::{name},", handler[1])
            self.assertIn(name, library)
        for name in (
            "delete_library_book_data",
            "pending_library_book_deletions",
            "finish_library_book_deletion",
            "backup_local_data",
            "prepare_local_data_restore",
            "commit_local_data_restore",
            "pending_local_data_restore",
            "finish_local_data_restore",
            "rollback_local_data_restore",
            "abort_local_data_restore",
            "local_data_storage_usage",
        ):
            self.assertIn(name, library)
        commands = (TAURI / "src/message_commands.rs").read_text(encoding="utf-8")
        for name in (
            "reading_memory_search",
            "reading_memory_snapshot_resource",
            "reading_memory_source_captures",
        ):
            self.assertIn(name, library)
            body = re.search(
                rf"(?ms)pub\(crate\) async fn {name}\b(.*?)(?=\n#\[tauri::command\]|\Z)",
                commands,
            )
            self.assertIsNotNone(body)
            self.assertIn("require_library_window(&window)?;", body[1])

    def test_cancelled_maintenance(self):
        adapter = (TAURI.parent / "src/lib/data/library-adapter.ts").read_text(
            encoding="utf-8"
        )
        for label in ("已取消备份", "已取消恢复"):
            self.assertIn(label, adapter)


if __name__ == "__main__":
    unittest.main()
