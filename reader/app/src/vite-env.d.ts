/// <reference types="svelte" />
/// <reference types="vite/client" />

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
    __athaHandleBack?: () => boolean;
    AthaSystemBars?: import("./lib/data/system-bars.ts").SystemBarsPort;
  }

  var readerPixels: ((value: number) => number) | undefined;
  var parseSafeXhtml: ((source: string) => Document | null) | undefined;
}

export {};
