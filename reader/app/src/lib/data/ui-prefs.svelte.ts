import {
  normalizeHighlightColor,
  normalizeHighlightStrength,
  type AnnotationHighlightColor,
  type AnnotationHighlightStrength,
} from "../engine/annotation-highlight-style.ts";

export type ShelfMobileColumns = 2 | 3 | 4;
export type ShelfDesktopDensity = "comfortable" | "standard" | "compact";
export type PageTurnStyle = "slide" | "cover" | "curl" | "scroll";
export type ReaderChromeStyle = "classic" | "minimal";

export type UiStyle = "material" | "classic";

export interface UiPreferences {
  uiStyle: UiStyle;
  shelfMobileColumns: ShelfMobileColumns;
  shelfDesktopDensity: ShelfDesktopDensity;
  shelfShowMeta: boolean;
  pageTurnStyle: PageTurnStyle;
  readerChromeStyle: ReaderChromeStyle;
  gesturePullBookmark: boolean;
  gestureSwipeUpNotes: boolean;
  annotationHighlightColor: AnnotationHighlightColor;
  annotationHighlightStrength: AnnotationHighlightStrength;
}

const STORAGE_KEY = "atha.ui.prefs.v1";

const DEFAULTS: UiPreferences = {
  uiStyle: "material",
  shelfMobileColumns: 3,
  shelfDesktopDensity: "standard",
  shelfShowMeta: true,
  pageTurnStyle: "slide",
  readerChromeStyle: "classic",
  gesturePullBookmark: true,
  gestureSwipeUpNotes: true,
  annotationHighlightColor: "yellow",
  annotationHighlightStrength: "soft",
};

function sanitize(raw: unknown): UiPreferences {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULTS };
  const obj = raw as Record<string, unknown>;
  return {
    uiStyle: obj.uiStyle === "classic" ? "classic" : DEFAULTS.uiStyle,
    shelfMobileColumns: [2, 3, 4].includes(Number(obj.shelfMobileColumns))
      ? (Number(obj.shelfMobileColumns) as ShelfMobileColumns)
      : DEFAULTS.shelfMobileColumns,
    shelfDesktopDensity: ["comfortable", "standard", "compact"].includes(String(obj.shelfDesktopDensity))
      ? (String(obj.shelfDesktopDensity) as ShelfDesktopDensity)
      : DEFAULTS.shelfDesktopDensity,
    shelfShowMeta: typeof obj.shelfShowMeta === "boolean" ? obj.shelfShowMeta : DEFAULTS.shelfShowMeta,
    pageTurnStyle: ["slide", "cover", "curl", "scroll"].includes(String(obj.pageTurnStyle))
      ? (String(obj.pageTurnStyle) as PageTurnStyle)
      : DEFAULTS.pageTurnStyle,
    readerChromeStyle: ["classic", "minimal"].includes(String(obj.readerChromeStyle))
      ? (String(obj.readerChromeStyle) as ReaderChromeStyle)
      : DEFAULTS.readerChromeStyle,
    gesturePullBookmark:
      typeof obj.gesturePullBookmark === "boolean" ? obj.gesturePullBookmark : DEFAULTS.gesturePullBookmark,
    annotationHighlightColor: normalizeHighlightColor(obj.annotationHighlightColor),
    annotationHighlightStrength: normalizeHighlightStrength(obj.annotationHighlightStrength),
    gestureSwipeUpNotes:
      typeof obj.gestureSwipeUpNotes === "boolean" ? obj.gestureSwipeUpNotes : DEFAULTS.gestureSwipeUpNotes,
  };
}

function loadInitial(): UiPreferences {
  if (typeof window === "undefined") return { ...DEFAULTS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? sanitize(JSON.parse(raw)) : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
}

class UiPrefsStore {
  state = $state<UiPreferences>(loadInitial());

  update(patch: Partial<UiPreferences>): void {
    const next = sanitize({ ...this.state, ...patch });
    this.state = next;
    this.persist(next);
  }

  setUiStyle(uiStyle: UiStyle): boolean {
    if (uiStyle === this.state.uiStyle) return true;
    const next = { ...this.state, uiStyle };
    if (!this.persist(next)) return false;
    this.state = next;
    return true;
  }

  setAnnotationHighlight(patch: Partial<Pick<UiPreferences, "annotationHighlightColor" | "annotationHighlightStrength">>): boolean {
    const next = sanitize({ ...this.state, ...patch });
    if (
      next.annotationHighlightColor === this.state.annotationHighlightColor &&
      next.annotationHighlightStrength === this.state.annotationHighlightStrength
    ) return true;
    if (!this.persist(next)) return false;
    this.state = next;
    return true;
  }

  private persist(next: UiPreferences): boolean {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return true;
    } catch {
      return false;
    }
  }

  reload(): void {
    this.state = loadInitial();
  }
}

export const uiPrefs = new UiPrefsStore();
