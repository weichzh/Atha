import type { ReadingMemoryTarget } from "./library.ts";
export { hasReaderLaunchParams as isReaderRoute } from "./lib/data/runtime.ts";

const libraryReturnKey = "atha.reader.library-return-origin";

function appHostOrigin(loc: Pick<Location, "protocol" | "host">): string {
  return `${loc.protocol}//${loc.host}`;
}

export function isExactAppLibraryRoot(url: Pick<URL, "pathname" | "search" | "hash" | "href">): boolean {
  const normalized = new URL("/", url.href).href;
  const bareOrigin = normalized.endsWith("/") ? normalized.slice(0, -1) : normalized;
  return (
    (url.pathname === "/" || url.pathname === "") &&
    !url.search &&
    !url.hash &&
    (url.href === normalized || url.href === bareOrigin)
  );
}

function consumeLibraryReturn(): boolean {
  try {
    const origin = sessionStorage.getItem(libraryReturnKey);
    sessionStorage.removeItem(libraryReturnKey);
    return origin === appHostOrigin(location);
  } catch {
    return false;
  }
}

function trackLibraryDeparture() {
  try {
    sessionStorage.removeItem(libraryReturnKey);
  } catch {
    return;
  }
  window.addEventListener("pagehide", () => {
    try {
      if (isExactAppLibraryRoot(location)) sessionStorage.setItem(libraryReturnKey, appHostOrigin(location));
      else sessionStorage.removeItem(libraryReturnKey);
    } catch {
      return;
    }
  });
}

export function setupLibraryReturn(readerRoute: boolean): boolean {
  if (readerRoute) return consumeLibraryReturn();
  trackLibraryDeparture();
  return false;
}

function cameFromAppLibraryRoot(): boolean {
  if (history.length <= 1) return false;
  if (!document.referrer) return true;
  try {
    const ref = new URL(document.referrer);
    return (
      ref.protocol === location.protocol &&
      ref.host === location.host &&
      (ref.pathname === "/" || ref.pathname === "") &&
      !ref.search &&
      !ref.hash
    );
  } catch {
    return false;
  }
}

export function returnToLibrary(hasLibraryReturn: boolean) {
  if (hasLibraryReturn && cameFromAppLibraryRoot()) history.back();
  else location.replace(new URL("/", location.href).href);
}

export function parseInitialJump(params: URLSearchParams | null, editionId: string): ReadingMemoryTarget | null {
  if (!params) return null;
  const memConv = params.get("memory-conversation");
  const memMsg = params.get("memory-message");
  const memRoot = params.get("memory-root");
  if (!memConv || !memMsg || !memRoot) return null;
  return {
    conversationId: memConv,
    messageId: memMsg,
    rootMessageId: memRoot,
    editionId,
  };
}
