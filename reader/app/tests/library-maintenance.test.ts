import assert from "node:assert/strict";
import test from "node:test";
import type { RestoreSummary } from "../src/library.ts";
import {
  backupLibrary,
  backupLibraryResult,
  loadLibraryShelfResult,
  restoreLibraryResult,
  createRestoreConfirmation,
  restoreLibrary,
} from "../src/lib/data/library-maintenance.ts";

const summary = { books: 2, files: 12, bytes: 2048, messageArchiveBytes: 512 };

test("预检确认逐次生效，销毁设置页时拒绝待确认和迟到的预检", async () => {
  const shown: RestoreSummary[] = [];
  const confirmation = createRestoreConfirmation((value) => shown.push(value));
  const cancelled = confirmation.request(summary);
  confirmation.decide(false);
  assert.equal(await cancelled, false);

  const next = { ...summary, books: 3 };
  const accepted = confirmation.request(next);
  confirmation.decide(true);
  assert.equal(await accepted, true);

  const pending = confirmation.request(summary);
  confirmation.dispose();
  confirmation.decide(true);
  assert.equal(await pending, false);
  assert.equal(await confirmation.request(next), false);
  assert.deepEqual(shown, [summary, next, summary]);
});

test("浏览器存储不可用时清除旧缺源列表，备份和恢复均报告失败", async () => {
  const status = { error: "", missing: ["旧记录"] };
  assert.equal(await backupLibrary(status), null);
  assert.deepEqual(status.missing, []);
  assert.equal(status.error, "备份失败：无法读取本地阅读记录。请重新打开应用后重试。");
  const confirmation = createRestoreConfirmation(() => assert.fail("未完成预检"));
  const result = await restoreLibrary(null, confirmation.request);
  assert.deepEqual(result, { ok: false, label: "恢复尚未确认，请返回书架重试。" });
});

test("新的恢复确认取消上一项，决定只作用于当前项", async () => {
  const shown: RestoreSummary[] = [];
  const confirmation = createRestoreConfirmation(value => shown.push(value));
  const first = confirmation.request(summary);
  const next = { ...summary, books: 5 };
  const second = confirmation.request(next);
  confirmation.decide(true);
  assert.deepEqual(await Promise.all([first, second]), [false, true]);
  assert.deepEqual(shown, [summary, next]);
});

test("书架取消和存储失败可直接从结果区分", async () => {
  assert.deepEqual(await loadLibraryShelfResult(false, () => false), { ok: false, reason: "cancelled" });
  const shelf = await loadLibraryShelfResult(true, () => true);
  assert.ok(!shelf.ok);
  assert.equal(shelf.reason, "list");
  const backup = await backupLibraryResult();
  assert.ok(!backup.ok && backup.reason === "export-failed");
  assert.equal(backup.error, "browser-storage-unavailable");
  assert.deepEqual(backup.missing, []);
  const restore = await restoreLibraryResult(null, async () => false);
  assert.ok(!restore.ok && restore.reason === "restore-failed");
  assert.equal(restore.error, "browser-storage-unavailable");
});
