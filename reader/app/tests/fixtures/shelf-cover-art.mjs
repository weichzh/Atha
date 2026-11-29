import { pathToFileURL } from "node:url";

// Original artwork. Each uninterrupted edge uses a different ink so a crop is visible.
export const edgeInks = {
  top: "#ed4641",
  right: "#f5c242",
  bottom: "#3475e2",
  left: "#aa52cb",
};

export const shelfCoverArt = {
  landscape: { width: 960, height: 540, name: "Landscape" },
  portrait: { width: 480, height: 720, name: "Portrait" },
  narrow: { width: 180, height: 1080, name: "Narrow" },
};

export function artworkTitle(shape) {
  return `Atha Cover QA ${shelfCoverArt[shape].name}: A Long Title That Stays On One Line`;
}

export function edgeCover(shape) {
  const { width, height, name } = shelfCoverArt[shape];
  const band = Math.round(Math.min(width, height) * 0.12);
  const side = shape === "narrow" ? Math.round(width * 0.29) : band;
  const cap = Math.max(band, Math.round(height * 0.09));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="${width}" height="${height}" fill="#186452"/>
<path fill="${edgeInks.left}" d="M0 0h${side}v${height}H0z"/>
<path fill="${edgeInks.right}" d="M${width - side} 0h${side}v${height}h-${side}z"/>
<path fill="${edgeInks.top}" d="M0 0h${width}v${cap}H0z"/>
<path fill="${edgeInks.bottom}" d="M0 ${height - cap}h${width}v${cap}H0z"/>
<circle cx="${width / 2}" cy="${height * 0.43}" r="${band * 1.3}" fill="none" stroke="#f5c242" stroke-width="${band / 5}"/>
<text x="${width / 2}" y="${height * 0.64}" text-anchor="middle" font-family="sans-serif" font-size="${band * 0.7}" fill="#f5c242">${name.toUpperCase()}</text>
</svg>`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const shape = process.argv[2];
  if (!Object.hasOwn(shelfCoverArt, shape)) throw new Error("Choose landscape, portrait, or narrow.");
  process.stdout.write(process.argv[3] === "--title" ? artworkTitle(shape) : edgeCover(shape));
}
