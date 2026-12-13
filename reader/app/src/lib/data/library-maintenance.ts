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

export async function loadLibraryShelf(
  isReturn: boolean,
  isCurrent: () => boolean,
  showShelf: (shelf: LibraryShelf) => Promise<void>,
): Promise<StartupImport | null> {
  if (isTauriRuntime() && libraryAvailable) {
    await resumeLibraryLocalDataRestore();
    if (!isCurrent()) return null;
    await resumeBookDataDeletions();
    if (!isCurrent()) return null;
  }

  const shelf = await listLibraryShelf();
  if (!isCurrent()) return null;
  await showShelf(shelf);
  if (!isCurrent() || isReturn || !isTauriRuntime() || !libraryAvailable) return null;
  const startup = await takeStartupImport();
  return isCurrent() ? startup : null;
}

const lastBackupKey = "atha.device.lastBackup";

export function readLastBackup(): string {
  try {
    return localStorage.getItem(lastBackupKey) ?? "";
  } catch {
    return "";
  }
}

export async function backupLibrary(status: { error: string; missing: string[] }) {
  status.error = "";
  status.missing = [];
  try {
    const result = await exportFullLocalDataBackup();
    if (!result.ok || !isTauriRuntime()) return { label: result.label };
    const lastBackup = new Date().toLocaleString("zh-CN");
    try {
      localStorage.setItem(lastBackupKey, lastBackup);
    } catch {
      status.error = "备份已导出，本机无法记录备份时间。";
    }
    return { label: result.label, lastBackup };
  } catch (error) {
    status.error = backupFailureMessage(error);
    if ((error instanceof Error ? error.message : error) === "missing-book-source") {
      status.missing = await missingLibrarySources().catch(() => []);
    }
    return null;
  }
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
      return new Promise((resolve) => {
        resolveDecision = resolve;
        show(summary);
      });
    },
    decide,
    dispose() {
      disposed = true;
      decide(false);
    },
  };
}

export async function restoreLibrary(
  file: File | null,
  confirm: (summary: RestoreSummary) => Promise<boolean>,
) {
  try {
    return await restoreFullLocalDataBackup(file, confirm);
  } catch (error) {
    const label = error === "invalid-local-data-backup"
      ? "备份文件无效，未恢复资料库。"
      : "恢复尚未确认，请返回书架重试。";
    return { ok: false, label };
  }
}
