import catalog from "../../../../assets/fluent-icons.json";

export const fluentIcons = catalog.icons;
export type FluentIconName = keyof typeof fluentIcons;

// Material factories take inline SVG. Only the bundled catalog can supply markup.
export function fluentMarkup(name: FluentIconName): string {
  const { size, paths } = fluentIcons[name];
  const body = paths.map(({ d, ...attributes }) =>
    `<path d="${d}" ${Object.entries(attributes).map(([key, value]) => `${key}="${value}"`).join(" ")}/>`
  ).join("");
  return `<svg viewBox="0 0 ${size} ${size}" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false">${body}</svg>`;
}
