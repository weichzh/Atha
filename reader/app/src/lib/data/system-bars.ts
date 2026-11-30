const safeEdges = ["top", "right", "bottom", "left"] as const;
type SafeAreaInsets = Record<typeof safeEdges[number], number>;

interface WindowGeometry extends SafeAreaInsets {
  appInsets: SafeAreaInsets;
  imeVisible: boolean;
  hostWidth: number;
  hostHeight: number;
}

export interface SystemBarsPort {
  postMessage(message: string): void;
  onmessage: ((event: MessageEvent<string>) => void) | null;
}

function isWindowGeometry(value: unknown): value is WindowGeometry {
  if (!value || typeof value !== "object" || !("imeVisible" in value) || typeof value.imeVisible !== "boolean") return false;
  const geometry = value as Record<string, unknown>;
  const appInsets = geometry.appInsets;
  const length = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
  return appInsets !== null && typeof appInsets === "object" &&
    length(geometry.hostWidth) && length(geometry.hostHeight) &&
    safeEdges.every(edge => length(geometry[edge]) && length((appInsets as Record<string, unknown>)[edge]));
}

let barsMode: string | undefined;
let bodySelection = false;
let batteryPercent: number | null = null;

/** Only the Android app-origin port can supply a percentage. */
export function watchReaderBattery(onRead: (percent: number | null) => void): () => void {
  const port = window.AthaSystemBars;
  if (!port) return () => {};
  const update = () => onRead(batteryPercent);
  const request = () => port.postMessage("battery:read");
  window.addEventListener("atha-reader-battery", update);
  update();
  request();
  const timer = window.setInterval(request, 60_000);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("atha-reader-battery", update);
  };
}

function bindShellImeGuard(readGeometry: () => WindowGeometry | null) {
  const root = document.documentElement;
  const visual = window.visualViewport;
  const searchField = ".app-frame input[type=search]";
  // Android normally resizes the layout viewport; some WebViews shrink only the visual viewport.
  const viewportHeight = () => visual?.scale === 1
    ? Math.min(window.innerHeight, Math.round(visual.height))
    : window.innerHeight;
  let baselineWidth = window.innerWidth;
  let baselineHeight = viewportHeight();
  let confirmedIme = false;

  const sync = () => {
    const width = window.innerWidth;
    const height = viewportHeight();
    const geometry = readGeometry();
    const dpr = window.devicePixelRatio;
    // Match both axes of the host before releasing a confirmed IME after rotation.
    // Android reports device pixels; allow only subpixel CSS rounding.
    const fillsHost = geometry !== null && geometry.hostWidth > 0 && geometry.hostHeight > 0 &&
      Math.abs(width - geometry.hostWidth / dpr) < 1 &&
      Math.abs(height - geometry.hostHeight / dpr) < 1;
    const restored = confirmedIme && !geometry?.imeVisible && fillsHost;
    if (geometry?.imeVisible) confirmedIme = true;
    else if (restored) confirmedIme = false;

    // A shrink before IME confirmation is only provisional and only while searching.
    // Focus loss (hardware-keyboard resize) or a confirmed recovery lets it rebase.
    const searching = document.activeElement?.matches(searchField);
    if (!confirmedIme && (restored || !searching || width !== baselineWidth || height >= baselineHeight)) {
      baselineWidth = width;
      baselineHeight = height;
    }
    root.toggleAttribute("data-shell-ime", confirmedIme || (searching === true && height < baselineHeight));
  };
  window.addEventListener("resize", sync);
  visual?.addEventListener("resize", sync);
  document.addEventListener("focusout", ({ target }) => {
    if (target instanceof Element && target.matches(searchField)) queueMicrotask(sync);
  });
  return sync;
}

export function bindSystemBarsListeners(): void {
  const port = window.AthaSystemBars;
  let geometry: WindowGeometry | null = null;
  // Older Android WebViews have native margins but no origin-scoped message port.
  const syncShellIme = port || /\bAndroid\b/.test(navigator.userAgent) ? bindShellImeGuard(() => geometry) : undefined;
  if (!port) return;

  const sync = () => {
    if (!geometry) return;
    const { style } = document.documentElement;
    let readerChanged = false;
    for (const edge of safeEdges) {
      const appProperty = `--app-safe-area-${edge}`;
      const appValue = `${geometry.appInsets[edge] / window.devicePixelRatio}px`;
      if (style.getPropertyValue(appProperty) !== appValue) style.setProperty(appProperty, appValue);
      const property = `--safe-area-${edge}`;
      const value = `${geometry[edge] / window.devicePixelRatio}px`;
      if (style.getPropertyValue(property) === value) continue;
      style.setProperty(property, value);
      readerChanged = true;
    }
    if (readerChanged) window.dispatchEvent(new Event("atha-safe-area-change"));
  };
  const subscribe = () => {
    port.postMessage("subscribe");
    if (barsMode) port.postMessage(barsMode);
    if (bodySelection) port.postMessage("selection:body");
  };

  port.onmessage = ({ data }) => {
    let next: unknown;
    try {
      next = JSON.parse(data);
    } catch {
      return;
    }
    if (next && typeof next === "object" && "batteryPercent" in next) {
      const level = next.batteryPercent;
      if (level === null || (typeof level === "number" && Number.isInteger(level) && level >= 0 && level <= 100)) {
        batteryPercent = level;
        window.dispatchEvent(new Event("atha-reader-battery"));
      }
      return;
    }
    if (!isWindowGeometry(next)) return;
    const imeHidden = geometry?.imeVisible === true && !next.imeVisible;
    geometry = next;
    syncShellIme?.();
    sync();
    if (imeHidden) {
      const input = document.activeElement;
      if (input instanceof HTMLInputElement && input.type === "search") input.blur();
    }
  };
  window.addEventListener("resize", sync);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) subscribe();
  });
  subscribe();
}

export function syncSystemBarsMode(immersive: boolean, dark: boolean): void {
  const next = `bars:${immersive ? "immersive" : "visible"}:${dark ? "dark" : "light"}`;
  if (next === barsMode) return;
  barsMode = next;
  window.AthaSystemBars?.postMessage(next);
}

export function setNativeSelectionSuppressed(selected: boolean): void {
  if (selected === bodySelection) return;
  bodySelection = selected;
  window.AthaSystemBars?.postMessage(selected ? "selection:body" : "selection:none");
}
