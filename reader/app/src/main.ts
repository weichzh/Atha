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
import { setupLibraryReturn } from "./route.ts";

if (isTauriRuntime()) {
  window.athaMessages = messageClient;
} else {
  installDemoFetchBridge();
}

const root = document.documentElement;
// Book and snapshot shadow roots inherit this same-origin mask.
root.style.setProperty("--atha-warning-icon", `url("${new URL(fluentWarningUrl, location.href).href}")`);
const readerRoute = hasReaderLaunchParams();
const hasLibraryReturn = setupLibraryReturn(readerRoute);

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
