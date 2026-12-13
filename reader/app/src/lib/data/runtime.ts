export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
}

export function isWebKitGtkRuntime(): boolean {
  return isTauriRuntime() && location.protocol === "tauri:" &&
    /\bLinux\b/.test(navigator.userAgent) && !/\bAndroid\b/.test(navigator.userAgent);
}

export function hasReaderLaunchParams(search: string = typeof location !== "undefined" ? location.search : ""): boolean {
  const params = new URLSearchParams(search);
  return params.has("manifest") || params.has("book") || params.has("entry");
}
