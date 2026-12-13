import {
  libraryAvailable, prepareBookLaunch, prepareReadingMemoryLaunch, readingMemoryParams,
  type LibraryBook, type ReadingMemoryJump,
} from "../../library.ts";
import { returnToLibrary } from "../../route.ts";
import { DEMO_PRIMARY_BOOK_ID } from "./demo-seed.ts";
import { isTauriRuntime } from "./runtime.ts";

export interface ReaderLaunchLabel {
  bookId: string;
  title: string;
  author: string;
}

const TRANSITION_KEY = "atha.open-transition.v1";
const TRANSITION_TTL_MS = 5000;

function saveReaderLaunchLabel(payload: ReaderLaunchLabel): void {
  if (typeof window === "undefined") return;
  try {
    const full = { ...payload, ts: Date.now() };
    window.sessionStorage.setItem(TRANSITION_KEY, JSON.stringify(full));
  } catch {
    return;
  }
}

export function consumeReaderLaunchLabel(bookId: string): ReaderLaunchLabel | null {
  try {
    const raw = window.sessionStorage.getItem(TRANSITION_KEY);
    window.sessionStorage.removeItem(TRANSITION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ReaderLaunchLabel & { ts: number };
    const matchesBook = parsed?.bookId === bookId ||
      (/^[a-f0-9]{16}$/.test(bookId) && /^[a-f0-9]{64}$/.test(parsed?.bookId) && parsed.bookId.startsWith(bookId));
    if (!matchesBook || typeof parsed.ts !== "number" || Date.now() - parsed.ts > TRANSITION_TTL_MS) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function opensReaderInPlace(): boolean {
  return !isTauriRuntime() || !libraryAvailable || Boolean(window.AthaSystemBars) || /\bAndroid\b/.test(navigator.userAgent);
}

async function prepareReaderHref(id: string, jump: ReadingMemoryJump | null): Promise<string> {
  if (jump && jump.editionId !== id) throw new Error("invalid-reading-memory-hit");
  if (!isTauriRuntime() || !libraryAvailable) {
    if (id !== DEMO_PRIMARY_BOOK_ID) throw new Error("demo-source-unavailable");
    const params = jump ? readingMemoryParams(jump) : new URLSearchParams({ version: id });
    params.set("manifest", "demo/manifest.json");
    return `?${params}`;
  }
  if (jump) return prepareReadingMemoryLaunch(jump);
  return (await prepareBookLaunch(id)).href;
}

export async function launchReader(
  book: LibraryBook,
  jump: ReadingMemoryJump | null,
  signal: AbortSignal,
  loadView: () => Promise<void>,
): Promise<string | null> {
  if (signal.aborted) return null;
  const inPlace = opensReaderInPlace();
  const view = inPlace ? loadView().then(() => true, () => false) : null;
  try {
    const href = await prepareReaderHref(book.id, jump);
    if (signal.aborted) {
      if (!inPlace) returnToLibrary(false);
      return null;
    }
    if (!view) {
      saveReaderLaunchLabel({ bookId: book.id, title: book.title, author: book.authors.join(" · ") });
      location.assign(href);
      return null;
    }
    const binding = new AbortController();
    const cancelled = new Promise<false>((resolve) => {
      signal.addEventListener("abort", () => resolve(false), { signal: binding.signal });
    });
    const loaded = await Promise.race([view, cancelled]);
    binding.abort();
    if (signal.aborted) return null;
    if (!loaded) throw new Error("reader-view-load");
    const url = new URL(href, location.href);
    history.replaceState({ athaReaderSpa: true }, "", url.href);
    return url.searchParams.get("manifest") || ".atha-reader.json";
  } catch (error) {
    if (signal.aborted) return null;
    throw error;
  }
}
