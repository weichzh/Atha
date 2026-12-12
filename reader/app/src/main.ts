import fluentWarningUrl from "../../assets/fluent-warning.svg?url&no-inline";
import "material/styles/base";
import "./styles/tokens.css";
import "./styles/app.css";
import { mount } from "svelte";
import App from "./App.svelte";
import { hasReaderLaunchParams, installDemoFetchBridge, isTauriRuntime } from "./lib/data/runtime.ts";
import { bindSystemBarsListeners, syncSystemBarsMode } from "./lib/data/system-bars.ts";
import { readerPaletteTone, resolveReaderPalette } from "../../web/reader-themes.mjs";
import { readAppTheme, readReaderAppearance } from "./library.ts";
import { messageClient } from "./messages.ts";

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
      // Fallback handled in exit handler when sessionStorage is unavailable.
    }
  });
}

if (isTauriRuntime()) {
  window.athaMessages = messageClient;
} else {
  installDemoFetchBridge();
}

const root = document.documentElement;
// Book and snapshot shadow roots inherit this same-origin mask.
root.style.setProperty("--atha-warning-icon", `url("${new URL(fluentWarningUrl, location.href).href}")`);
const readerRoute = hasReaderLaunchParams();
const hasLibraryReturn = readerRoute && consumeLibraryReturn();
if (!readerRoute) trackLibraryDeparture();

const params = new URLSearchParams(location.search);
const systemDark = matchMedia("(prefers-color-scheme: dark)").matches;
let tone: "light" | "dark";
if (readerRoute) {
  const appearance = readReaderAppearance(
    params.has("verify") && !params.has("persist") ? null : undefined, params.has("state-probe"),
  );
  const palette = resolveReaderPalette(appearance, systemDark);
  tone = readerPaletteTone(palette);
  root.dataset.openingTheme = palette;
  root.style.setProperty("--reader-brightness", String(appearance.brightness / 100));
} else {
  const appTheme = readAppTheme();
  tone = appTheme === "system" ? systemDark ? "dark" : "light" : appTheme;
  root.dataset.appTheme = tone;
  root.dataset.appTone = tone;
}

root.dataset.theme = "baseline";
root.dataset.themeMode = tone;
bindSystemBarsListeners();
syncSystemBarsMode(false, tone === "dark");

const app = mount(App, {
  target: document.getElementById("app")!,
  props: { hasLibraryReturn },
});

export default app;
