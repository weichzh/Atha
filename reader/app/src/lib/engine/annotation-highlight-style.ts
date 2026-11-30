// Keep the soft yellow pair equal to the default rules in book-theme.css.
export const ANNOTATION_HIGHLIGHT_PALETTE = {
  yellow: {
    soft: ["rgba(217, 155, 67, 0.26)", "rgba(232, 175, 84, 0.24)"],
    clear: ["rgba(217, 155, 67, 0.48)", "rgba(232, 175, 84, 0.40)"],
  },
  teal: {
    soft: ["rgba(47, 161, 128, 0.25)", "rgba(81, 193, 153, 0.23)"],
    clear: ["rgba(47, 161, 128, 0.43)", "rgba(81, 193, 153, 0.38)"],
  },
  blue: {
    soft: ["rgba(106, 117, 219, 0.24)", "rgba(133, 147, 245, 0.25)"],
    clear: ["rgba(106, 117, 219, 0.42)", "rgba(133, 147, 245, 0.40)"],
  },
} as const;

export type AnnotationHighlightColor = keyof typeof ANNOTATION_HIGHLIGHT_PALETTE;
export type AnnotationHighlightStrength = keyof (typeof ANNOTATION_HIGHLIGHT_PALETTE)["yellow"];

export function normalizeHighlightColor(value: unknown): AnnotationHighlightColor {
  return value === "teal" || value === "blue" ? value : "yellow";
}

export function normalizeHighlightStrength(value: unknown): AnnotationHighlightStrength {
  return value === "clear" ? value : "soft";
}

// Only app-owned literals reach the shadow stylesheet. Chromium 114 resolves
// var() to transparent on these pseudo-elements. Match the book's semantic tone
// on the originating element, including warm palettes presented in dark mode.
export const ANNOTATION_HIGHLIGHT_CSS = Object.entries(ANNOTATION_HIGHLIGHT_PALETTE)
  .flatMap(([color, strengths]) => Object.entries(strengths).flatMap(([strength, colors]) => {
    if (color === "yellow" && strength === "soft") return [];
    const host = `:host([data-annotation-highlight="${color}-${strength}"])`;
    return [".book:not([data-theme=\"dark\"])", ".book[data-theme=\"dark\"]"]
      .map((book, tone) => `:is(${host} > ${book}, ${host} > ${book} *)::highlight(atha-highlights) { background-color: ${colors[tone]}; }`);
  }))
  .join("\n");
