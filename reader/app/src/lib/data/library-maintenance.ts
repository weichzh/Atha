import {
  backupFailureMessage,
  libraryAvailable,
  missingLibrarySources,
  resumeBookDataDeletions,
  takeStartupImport,
  type LibraryShelf,
  type RestoreSummary,
  type StartupImport,
} from "../../library.ts";
import {
  exportFullLocalDataBackup,
  listLibraryShelf,
  restoreFullLocalDataBackup,
  resumeLibraryLocalDataRestore,
} from "./library-adapter.ts";
import { isTauriRuntime } from "./runtime.ts";

type ShelfStage = "restore" | "deletions" | "list" | "show" | "startup-import";

export type ShelfLoadResult =
  | { ok: true; shelf: LibraryShelf; startup: StartupImport | null }
  | { ok: false; reason: "cancelled" }
  | { ok: false; reason: ShelfStage; error: unknown };

export async function loadLibraryShelfResult(
  isReturn: boolean,
  isCurrent: () => boolean,
  showShelf?: (shelf: LibraryShelf) => Promise<void>,
): Promise<ShelfLoadResult> {
  const cancelled = { ok: false, reason: "cancelled" } as const;
  const native = isTauriRuntime() && libraryAvailable;
  let stage: ShelfStage = "restore";
  try {
    if (!isCurrent()) return cancelled;
    if (native) {
      await resumeLibraryLocalDataRestore();
      if (!isCurrent()) return cancelled;
      stage = "deletions";
      await resumeBookDataDeletions();
      if (!isCurrent()) return cancelled;
    }
    stage = "list";
    const shelf = await listLibraryShelf();
    if (!isCurrent()) return cancelled;
    if (showShelf) {
      stage = "show";
      await showShelf(shelf);
      if (!isCurrent()) return cancelled;
    }
    stage = "startup-import";
    const startup = native && !isReturn ? await takeStartupImport() : null;
    return isCurrent() ? { ok: true, shelf, startup } : cancelled;
  } catch (error) {
    return { ok: false, reason: stage, error };
  }
}

export async function loadLibraryShelf(
  isReturn: boolean,
  isCurrent: () => boolean,
  showShelf: (shelf: LibraryShelf) => Promise<void>,
): Promise<StartupImport | null> {
  const result = await loadLibraryShelfResult(isReturn, isCurrent, showShelf);
  if (result.ok) return result.startup;
  if (result.reason === "cancelled") return null;
  throw result.error;
}

const lastBackupKey = "atha.device.lastBackup";

export function readLastBackup(): string {
  try {
    return localStorage.getItem(lastBackupKey) ?? "";
  } catch {
    return "";
  }
}

export type BackupResult =
  | { ok: true; label: string; lastBackup?: string; warning?: "timestamp-write-failed" }
  | { ok: false; reason: "cancelled"; label: string }
  | { ok: false; reason: "export-failed"; error: unknown; missing: string[]; label: string };

export async function backupLibraryResult(): Promise<BackupResult> {
  try {
    const result = await exportFullLocalDataBackup();
    if (!result.ok || !isTauriRuntime()) return result;
    const lastBackup = new Date().toLocaleString("zh-CN");
    try {
      localStorage.setItem(lastBackupKey, lastBackup);
      return { ...result, lastBackup };
    } catch {
      return { ...result, lastBackup, warning: "timestamp-write-failed" };
    }
  } catch (error) {
    const code = error instanceof Error ? error.message : error;
    const missing = code === "missing-book-source" ? await missingLibrarySources().catch(() => []) : [];
    return { ok: false, reason: "export-failed", error: code, missing, label: backupFailureMessage(error) };
  }
}

export async function backupLibrary(status: { error: string; missing: string[] }) {
  status.error = "";
  status.missing = [];
  const result = await backupLibraryResult();
  if (!result.ok && result.reason === "export-failed") {
    status.error = result.label;
    status.missing = result.missing;
    return null;
  }
  if (!result.ok || !result.lastBackup) return { label: result.label };
  if (result.warning) status.error = "备份已导出，本机无法记录备份时间。";
  return { label: result.label, lastBackup: result.lastBackup };
}

export function createRestoreConfirmation(show: (summary: RestoreSummary) => void) {
  let disposed = false;
  let resolveDecision: ((accepted: boolean) => void) | undefined;

  function decide(accepted: boolean) {
    resolveDecision?.(accepted);
    resolveDecision = undefined;
  }

  return {
    request(summary: RestoreSummary): Promise<boolean> {
      if (disposed) return Promise.resolve(false);
      decide(false);
      return new Promise((resolve, reject) => {
        resolveDecision = resolve;
        try {
          show(summary);
        } catch (error) {
          if (resolveDecision === resolve) resolveDecision = undefined;
          reject(error);
        }
      });
    },
    decide,
    dispose() {
      disposed = true;
      decide(false);
    },
  };
}

export async function restoreLibraryResult(
  file: File | null,
  confirm: (summary: RestoreSummary) => Promise<boolean>,
) {
  try {
    return await restoreFullLocalDataBackup(file, confirm);
  } catch (error) {
    const code = error instanceof Error ? error.message : error;
    const label = code === "invalid-local-data-backup"
      ? "备份文件无效，未恢复资料库。"
      : "恢复尚未确认，请返回书架重试。";
    const reason = code === "invalid-local-data-backup" ? "invalid-backup" : "restore-failed";
    return { ok: false, reason, error: code, label } as const;
  }
}

export async function restoreLibrary(
  file: File | null,
  confirm: (summary: RestoreSummary) => Promise<boolean>,
) {
  const { ok, label } = await restoreLibraryResult(file, confirm);
  return { ok, label };
}
