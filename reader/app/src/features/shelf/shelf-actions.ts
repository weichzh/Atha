import { importBooks, libraryAvailable, type LibraryBook } from "../../library.ts";
import { DEMO_BOOKS, DEMO_PRIMARY_BOOK_ID } from "../../lib/data/demo-seed.ts";
import { loadLibraryShelfResult } from "../../lib/data/library-maintenance.ts";
import { launchReader } from "../../lib/data/reader-launch.ts";

export async function loadShelf(isCurrent: () => boolean) {
  if (!libraryAvailable) {
    return { books: DEMO_BOOKS.filter(book => book.id === DEMO_PRIMARY_BOOK_ID), grouping: { groups: [], members: [] }, startup: null };
  }
  const result = await loadLibraryShelfResult(false, isCurrent);
  if (!result.ok) throw new Error("shelf-load");
  return { ...result.shelf, startup: result.startup };
}

export const importLocalBooks = libraryAvailable ? importBooks : null;

export function prepareReader(book: LibraryBook, signal: AbortSignal) {
  return launchReader(book, null, signal, async () => {});
}
