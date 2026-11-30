import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";

// Run the production settings/shelf against a controlled native IPC seam.
// The backend recovery implementation is covered by the Rust interruption fixture.
function installRestoreFixture(mode) {
  const id = "a".repeat(64);
  const key = `atha.reader.progress.${id.slice(0, 16)}.v1`;
  const makeProgress = (offset) => JSON.stringify({
    schema: 1, contentVersion: id,
    locator: JSON.stringify({ schema: 1, contentVersion: id, start: { section: "ch1", offset } }),
  });
  const state = (offset) => ({ schema: 1, records: [{ key, value: makeProgress(offset) }] });
  const rawSet = Storage.prototype.setItem;
  const get = (name) => sessionStorage.getItem(`restore-test.${name}`);
  const set = (name, value) => rawSet.call(sessionStorage, `restore-test.${name}`, value);
  const current = () => {
    const progress = localStorage.getItem(key);
    return progress === null ? null : JSON.parse(JSON.parse(progress).locator).start.offset;
  };
  const trace = (event) => set("trace", JSON.stringify([...JSON.parse(get("trace")), event]));
  if (!get("phase")) {
    set("phase", "A");
    set("trace", "[]");
    rawSet.call(localStorage, key, makeProgress(7));
  }
  let busyRecoveryReads = 0;
  window.restoreProbe = {
    trace: () => JSON.parse(get("trace")),
    writeAsLegacy: () => rawSet.call(localStorage, key, makeProgress(29)),
    phase: () => get("phase"),
    returnFromReader(busyReads) {
      busyRecoveryReads = busyReads;
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    },
  };
  Storage.prototype.setItem = function (name, value) {
    if (this === localStorage && name === key) {
      const offset = JSON.parse(JSON.parse(value).locator).start.offset;
      trace(`write:${offset}`);
      if (mode === "write-fails" && offset === 29) throw new DOMException("fixture", "QuotaExceededError");
    }
    return rawSet.call(this, name, value);
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
    transformCallback: () => 1,
    unregisterCallback() {},
    async invoke(command, args) {
      switch (command) {
        case "prepare_local_data_restore":
          trace(`prepare:${current()}`);
          if (args.previousBrowserState.records.find((record) => record.key === key)?.value !== makeProgress(7)) {
            throw Error("wrong A snapshot");
          }
          set("phase", "prepared");
          // The preparation receipt is intentionally distinguishable from the committed snapshot.
          return { token: "fixture", rollback: false, browserState: state(88) };
        case "commit_local_data_restore":
          trace(`commit-start:${current()}`);
          await new Promise((resolve) => { window.restoreProbe.releaseCommit = resolve; });
          if (mode === "commit-fails") {
            trace("commit-rejected");
            throw "local-data-restore-failed";
          }
          set("phase", "committed");
          trace("commit-ok");
          return { token: "fixture", rollback: false, browserState: state(29) };
        case "rollback_local_data_restore":
          trace("rollback");
          set("phase", "rollback");
          return state(7);
        case "finish_local_data_restore": {
          trace(`finish:${current()}`);
          if (args.token !== "fixture" || current() !== (get("phase") === "committed" ? 29 : 7)) {
            throw Error("unmatched browser/backend state");
          }
          if (mode === "finish-fails" && !get("finish-failed")) {
            set("finish-failed", "1");
            throw "local-data-recovery-failed";
          }
          set("phase", get("phase") === "committed" ? "B" : "A");
          return;
        }
        case "pending_local_data_restore": {
          if (busyRecoveryReads !== 0) {
            if (busyRecoveryReads > 0) busyRecoveryReads--;
            trace("recover-busy");
            throw "local-data-busy";
          }
          if (get("phase") === "prepared") {
            trace("recover-prepared");
            set("phase", "rollback");
          }
          if (get("phase") === "rollback") return { token: "fixture", rollback: true, browserState: state(7) };
          if (get("phase") === "committed") return { token: "fixture", rollback: false, browserState: state(29) };
          return null;
        }
        case "list_library_shelf": {
          const phase = get("phase");
          if (phase !== "A" && phase !== "B") throw "local-data-busy";
          trace(`shelf:${phase}:${current()}`);
          return {
            books: [],
            grouping: { groups: [{ id: "b".repeat(32), name: `资料组 ${phase}` }], members: [] },
          };
        }
        case "pending_library_book_deletions":
        case "list_local_dictionaries":
          return [];
        case "local_data_storage_usage":
          return { totalBytes: 0, booksBytes: 0, cacheBytes: 0, dictionariesBytes: 0, messagesBytes: 0, preferencesBytes: 0 };
        case "take_startup_import":
        case "plugin:event|unlisten":
          return null;
        case "plugin:event|listen":
          return 1;
        default:
          throw Error(`Unexpected native call: ${command}`);
      }
    },
  };
}

const button = (page, name) => page.getByRole("button", { name, exact: true });
const group = (page, label) => button(page, `资料组 ${label} 0 册`);
const traces = (page) => page.evaluate(() => window.restoreProbe.trace());

async function run(browser, url, mode) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.addInitScript(installRestoreFixture, mode);
    await page.goto(url);
    await group(page, "A").waitFor();
    await page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "设置" }).click();
    await page.locator('[data-setting="storage"]').click();
    await button(page, "从备份文件恢复").click();
    await button(page, "开始恢复").click();
    await page.waitForFunction(() => typeof window.restoreProbe.releaseCommit === "function");
    assert.deepEqual(await traces(page), ["shelf:A:7", "prepare:7", "commit-start:7"],
      "Prepare must leave the original browser state intact while commit is pending");

    if (mode === "prepared-reload") {
      await page.evaluate(() => window.restoreProbe.writeAsLegacy());
      await page.reload();
      await group(page, "A").waitFor();
      assert.deepEqual((await traces(page)).slice(3), ["recover-prepared", "write:7", "finish:7", "shelf:A:7"]);
    } else {
      await page.evaluate(() => window.restoreProbe.releaseCommit());
      if (mode === "finish-fails") {
        await page.getByText("恢复尚未确认，请返回书架重试。").waitFor();
        assert.equal(await page.evaluate(() => window.restoreProbe.phase()), "committed");
        await page.reload();
        await group(page, "B").waitFor();
        assert.deepEqual((await traces(page)).slice(3), [
          "commit-ok", "write:29", "finish:29", "write:29", "finish:29", "shelf:B:29",
        ]);
      } else {
        const ok = mode === "success";
        await page.getByText(ok ? "已从 .atha-data 备份完整恢复" : "恢复失败，已还原原有资料库").waitFor();
        await page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "书架" }).click();
        await group(page, ok ? "B" : "A").waitFor();
        assert.deepEqual((await traces(page)).slice(3), {
          success: ["commit-ok", "write:29", "finish:29", "shelf:B:29"],
          "commit-fails": ["commit-rejected", "rollback", "write:7", "finish:7", "shelf:A:7"],
          "write-fails": ["commit-ok", "write:29", "write:7", "rollback", "write:7", "finish:7", "shelf:A:7"],
        }[mode]);
      }
    }
    assert.deepEqual(errors, []);
    console.log(`local-data restore: ${mode} passed`);
  } finally {
    await page.close();
  }
}

async function verifyRecoveryContention(browser, url) {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  page.setDefaultTimeout(4000);
  try {
    await page.addInitScript(installRestoreFixture, "success");
    await page.goto(url);
    await group(page, "A").waitFor();
    await page.evaluate(() => window.restoreProbe.returnFromReader(2));
    await page.waitForFunction(() => window.restoreProbe.trace().length >= 4);
    assert.deepEqual(await traces(page), ["shelf:A:7", "recover-busy", "recover-busy", "shelf:A:7"]);
    await group(page, "A").waitFor();

    await page.evaluate(() => window.restoreProbe.returnFromReader(-1));
    await page.getByText("未能读取本地书架，请检查资料目录状态后重试。").waitFor();
    const unavailable = (await traces(page)).slice(4);
    assert.equal(unavailable.length, 4);
    assert.ok(unavailable.every(event => event === "recover-busy"),
      "a recovery lock that stays busy must not expose the shelf");
    assert.equal(await group(page, "A").count(), 0);
  } finally {
    await page.close();
  }
}

const appRoot = fileURLToPath(new URL("../", import.meta.url));
const server = await preview({ root: appRoot, preview: { host: "127.0.0.1", port: 0, strictPort: true } });
let browser;
try {
  browser = await chromium.launch();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  if (process.argv.includes("--contention")) {
    await verifyRecoveryContention(browser, url);
    console.log("local-data restore: transient and persistent lock contention passed");
  } else {
    for (const mode of ["success", "commit-fails", "write-fails", "prepared-reload", "finish-fails"]) {
      await run(browser, url, mode);
    }
  }
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
}
