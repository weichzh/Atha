const APPLICATION_DEFAULTS = Object.freeze({
  theme: "system",
  brightness: 100,
  fontSize: 19,
  fontFamily: "book",
  density: "standard",
});
const LEGACY_MARGIN_KEYS = ["marginTopPx", "marginRightPx", "marginBottomPx", "marginLeftPx"];
const LEGACY_BOOK_KEYS = Object.freeze([
  "sourceStyles",
  "userStylesEnabled",
  "userStylesheet",
]);
const BOOK_DEFAULTS = Object.freeze({
  sourceStyles: true,
  userStylesEnabled: true,
  readingMode: "paged",
  pageMargin: "standard",
  paragraphIndent: "none",
  paragraphSpacing: "book",
  styleModules: Object.freeze([]),
});
const MAX_STYLE_MODULES = STYLE_MODULE_LIMITS.modules;
const MAX_STYLE_MODULE_BYTES = STYLE_MODULE_LIMITS.moduleBytes;
const MAX_COMBINED_STYLE_BYTES = STYLE_MODULE_LIMITS.combinedBytes;
const UTF8 = new TextEncoder();
const LINE_HEIGHT_RATIOS = Object.freeze({ compact: 1.55, standard: 1.8, comfortable: 2.05 });
const PAGE_MARGINS = Object.freeze({ narrow: 24, standard: 32, wide: 48 });

function readerPixels(value) {
  return Math.round(value * devicePixelRatio);
}

export function createPreferences({ root, reader, content, assert }) {
  let application = { ...APPLICATION_DEFAULTS };
  let book = { ...BOOK_DEFAULTS };
  let body = null;
  let styles = null;
  const modulePackages = createStyleModulePackageCodec((css) => content.validateStylesheet(css));
  const { validateModules } = modulePackages;
  const darkScheme = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
  function syncPageMargins() {
    const margin = `${readerPixels(PAGE_MARGINS[book.pageMargin])}px`;
    reader.style.setProperty("--page-left-margin", margin);
    reader.style.setProperty("--page-right-margin", margin);
  }
  globalThis.addEventListener?.("resize", syncPageMargins);

  function syncThemeTone(palette, theme) {
    const tone = readerPaletteTone(palette);
    for (const element of [root, content.book]) {
      element.dataset.themeTone = tone;
      if (theme) element.dataset.theme = theme;
      else delete element.dataset.theme;
      if (palette === "warm-dark") element.dataset.themePalette = palette;
      else delete element.dataset.themePalette;
    }
  }

  function ensure(condition, code = "invalid-preference") {
    if (!condition) throw new Error(code);
  }

  function exact(value, expected) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const keys = Object.keys(value).sort();
    return keys.length === expected.length && keys.every((key, index) => key === expected[index]);
  }

  function validateApplication(value) {
    ensure(value && typeof value === "object" && !Array.isArray(value));
    const legacyControls = Object.hasOwn(value, "tapToPaginate") || Object.hasOwn(value, "swipeToPaginate");
    const normalized = {
      brightness: 100,
      ...value,
    };
    if (legacyControls) {
      normalized.fontSize = { 24: 16, 32: 19, 40: 24 }[normalized.fontSize] ?? 19;
    }
    delete normalized.tapToPaginate;
    delete normalized.swipeToPaginate;
    for (const key of LEGACY_MARGIN_KEYS) delete normalized[key];
    ensure(
      exact(normalized, [
        ...Object.keys(APPLICATION_DEFAULTS),
        ...["dayTheme", "nightTheme"].filter(key => Object.hasOwn(normalized, key)),
      ].sort()) &&
        READER_THEMES.includes(normalized.theme) &&
        validReaderThemeDefaults(normalized) &&
        Number.isInteger(normalized.brightness) &&
        normalized.brightness >= 70 &&
        normalized.brightness <= 120 &&
        Number.isInteger(normalized.fontSize) &&
        normalized.fontSize >= 16 &&
        normalized.fontSize <= 40 &&
        ["book", "serif", "sans"].includes(normalized.fontFamily) &&
        Object.hasOwn(LINE_HEIGHT_RATIOS, normalized.density),
    );
    return normalized;
  }

  function validateBook(value) {
    ensure(value && typeof value === "object" && !Array.isArray(value));
    if (exact(value, [...LEGACY_BOOK_KEYS].sort())) {
      ensure(
        typeof value.sourceStyles === "boolean" &&
          typeof value.userStylesEnabled === "boolean" &&
          typeof value.userStylesheet === "string" &&
          value.userStylesheet.length <= MAX_STYLE_MODULE_BYTES,
      );
      return {
        ...BOOK_DEFAULTS,
        sourceStyles: value.sourceStyles,
        userStylesEnabled: value.userStylesEnabled,
        styleModules: modulePackages.migrateStylesheet(value.userStylesheet),
      };
    }
    const normalized = { readingMode: "paged", ...value };
    if (normalized.paragraphIndent === "book") normalized.paragraphIndent = "none";
    ensure(
      exact(normalized, Object.keys(BOOK_DEFAULTS).sort()) &&
        typeof normalized.sourceStyles === "boolean" &&
        typeof normalized.userStylesEnabled === "boolean" &&
        ["paged", "scroll"].includes(normalized.readingMode) &&
        Object.hasOwn(PAGE_MARGINS, normalized.pageMargin) &&
        ["none", "two"].includes(normalized.paragraphIndent) &&
        ["book", "compact", "comfortable"].includes(normalized.paragraphSpacing),
    );
    return { ...normalized, styleModules: validateModules(normalized.styleModules, true) };
  }

  function visualStylesheet(value) {
    const rules = [];
    if (value.paragraphIndent === "none") {
      rules.push(".book p { text-indent: 0 !important; }");
    } else if (value.paragraphIndent === "two") {
      rules.push(".book p { text-indent: 2em !important; }");
    }
    if (value.paragraphSpacing === "compact") {
      rules.push(".book p { margin-block: 0.25em !important; }");
    } else if (value.paragraphSpacing === "comfortable") {
      rules.push(".book p { margin-block: 0.9em !important; }");
    }
    return rules.join("\n");
  }

  function composedStylesheet(value) {
    const modules = value.userStylesEnabled
      ? value.styleModules.filter((module) => module.enabled && module.css.trim()).map((module) => module.css)
      : [];
    const css = [visualStylesheet(value), ...modules].filter(Boolean).join("\n");
    ensure(UTF8.encode(css).length <= MAX_COMBINED_STYLE_BYTES);
    return css;
  }

  function effectiveBook(value) {
    const stylesheet = composedStylesheet(value);
    return {
      sourceStyles: value.sourceStyles,
      userStylesEnabled: Boolean(stylesheet),
      userStylesheet: stylesheet,
    };
  }

  function apply(nextApplication = application, nextBook = book) {
    const palette = resolveReaderPalette(nextApplication, darkScheme?.matches ?? false);
    const tone = readerPaletteTone(palette);
    const theme = nextApplication.theme === "system" && !nextApplication[tone === "dark" ? "nightTheme" : "dayTheme"]
      ? null : tone === "dark" ? "dark" : palette;
    const nextBody = readerBodyInputs({ ...nextApplication, ...nextBook }, palette, theme, devicePixelRatio);
    const nextStyles = effectiveBook(nextBook);
    if (!sameReaderInputs(styles, nextStyles)) {
      content.setStyles(nextStyles);
      styles = nextStyles;
    }

    const brightness = String(nextApplication.brightness / 100);
    if (root.style.getPropertyValue("--reader-brightness") !== brightness) {
      root.style.setProperty("--reader-brightness", brightness);
    }
    const needsBody = !sameReaderInputs(body, nextBody);
    application = nextApplication;
    book = nextBook;
    if (needsBody) {
      if (body?.palette !== palette || body.theme !== theme) syncThemeTone(palette, theme);
      reader.dataset.readingMode = book.readingMode;
      content.book.dataset.readingMode = book.readingMode;
      if (application.fontFamily === "book") delete content.book.dataset.fontFamily;
      else content.book.dataset.fontFamily = application.fontFamily;
      reader.style.setProperty("--reader-line-height", String(LINE_HEIGHT_RATIOS[application.density]));
      syncPageMargins();
      body = nextBody;
    }
    return snapshot();
  }

  function layoutInputs() {
    return { fontSize: application.fontSize, body, styles: content.styleInputs() };
  }

  function refreshSystemTheme() {
    return apply();
  }

  function update(scope, patch) {
    ensure(patch && typeof patch === "object" && !Array.isArray(patch));
    if (scope === "application") {
      ensure(Object.keys(patch).every((key) => Object.hasOwn(APPLICATION_DEFAULTS, key) || key === "dayTheme" || key === "nightTheme"));
      return apply(validateApplication({ ...application, ...patch }), book);
    }
    ensure(scope === "book");
    ensure(Object.keys(patch).every((key) => Object.hasOwn(BOOK_DEFAULTS, key)));
    return apply(application, validateBook({ ...book, ...patch }));
  }

  function reset(scope) {
    if (scope === "application") return apply({ ...APPLICATION_DEFAULTS }, book);
    ensure(scope === "book");
    return apply(application, { ...BOOK_DEFAULTS });
  }

  function restore(value) {
    ensure(value && typeof value === "object" && !Array.isArray(value));
    const nextApplication = validateApplication(value.application);
    const nextBook = validateBook(value.book);
    return apply(nextApplication, nextBook);
  }

  function snapshot() {
    const frozenModules = Object.freeze(book.styleModules.map((module) => Object.freeze({ ...module })));
    const frozenBook = Object.freeze({ ...book, styleModules: frozenModules });
    return Object.freeze({
      application: Object.freeze({ ...application }),
      book: frozenBook,
      effective: Object.freeze({ ...application, ...frozenBook }),
    });
  }

  function bind({ onRefreshSystemTheme }) {
    darkScheme?.addEventListener("change", onRefreshSystemTheme);
    return () => darkScheme?.removeEventListener("change", onRefreshSystemTheme);
  }

  function benchmarkStyleModules(iterations = 20) {
    const saved = book;
    const padding = "x".repeat(1900);
    const styleModules = Array.from({ length: MAX_STYLE_MODULES }, (_, index) => ({
      id: `benchmark-${index}`,
      name: `Benchmark ${index}`,
      group: "benchmark",
      enabled: true,
      css: `.book p:nth-of-type(${index + 1}) { --atha-benchmark-${index}: "${padding}"; }`,
    }));
    const durations = [];
    try {
      for (let index = 0; index < iterations; index += 1) {
        const started = performance.now();
        const candidate = validateBook({
          ...BOOK_DEFAULTS,
          styleModules: styleModules.map((module, moduleIndex) =>
            moduleIndex === 0
              ? { ...module, css: `${module.css}\n.book { --atha-benchmark-run: ${index}; }` }
              : module,
          ),
        });
        content.setStyles(effectiveBook(candidate));
        durations.push(performance.now() - started);
      }
    } finally {
      content.setStyles(effectiveBook(saved));
    }
    durations.sort((left, right) => left - right);
    return Object.freeze({
      modules: styleModules.length,
      bytes: styleModules.reduce((total, module) => total + UTF8.encode(module.css).length, 0),
      p95Ms: durations[Math.ceil(durations.length * 0.95) - 1],
    });
  }

  for (const invalid of [
    ["application", { theme: "sepia" }],
    ["application", { brightness: 121 }],
    ["application", { fontSize: 15 }],
    ["application", { unknown: true }],
    ["book", { unknown: true }],
  ]) {
    let rejected = false;
    try {
      update(...invalid);
    } catch {
      rejected = true;
    }
    assert(rejected, "sample-boundary");
  }
  const migratedApplication = validateApplication({
    ...APPLICATION_DEFAULTS,
    marginTopPx: 80,
    marginRightPx: 24,
    marginBottomPx: 96,
    marginLeftPx: 40,
  });
  const migratedBook = validateBook({
    sourceStyles: true,
    userStylesEnabled: true,
    userStylesheet: ".book p { letter-spacing: 1px; }",
  });
  assert(
    LEGACY_MARGIN_KEYS.every((key) => !Object.hasOwn(migratedApplication, key)) &&
      migratedBook.styleModules.length === 1 &&
      migratedBook.styleModules[0].id === "legacy-user-css",
    "sample-boundary",
  );
  let duplicateRejected = false;
  try {
    validateModules([migratedBook.styleModules[0], migratedBook.styleModules[0]]);
  } catch {
    duplicateRejected = true;
  }
  assert(duplicateRejected, "sample-boundary");
  for (const invalidModules of [
    [{ ...migratedBook.styleModules[0], unknown: true }],
    [{ ...migratedBook.styleModules[0], id: "INVALID" }],
    [{ ...migratedBook.styleModules[0], css: "中".repeat(10923) }],
    Array.from({ length: MAX_STYLE_MODULES + 1 }, (_, index) => ({
      ...migratedBook.styleModules[0],
      id: `overflow-${index}`,
    })),
    [
      { ...migratedBook.styleModules[0], id: "combined-a", css: "x".repeat(32768) },
      { ...migratedBook.styleModules[0], id: "combined-b", css: "x".repeat(32768) },
      { ...migratedBook.styleModules[0], id: "combined-c", css: "x" },
    ],
  ]) {
    let rejected = false;
    try {
      validateModules(invalidModules);
    } catch {
      rejected = true;
    }
    assert(rejected, "sample-boundary");
  }
  apply();
  return Object.freeze({ benchmarkStyleModules, bind, layoutInputs, refreshSystemTheme, reset, restore, snapshot, update });
}
