import { pathToFileURL } from "node:url";

// Original, public test books; the array order is their native import order.
export const shelfSortSeries = "书架排序验收";

export const shelfSortSeed = [
  { title: "Alpha 2", author: "Zhou", favorite: true, percent: 80 },
  { title: "Alpha 10", author: "Lin 2", favorite: false, percent: 10 },
  { title: "百页", author: "Lin 10", favorite: true, percent: null, stale: true },
  { title: "海风", author: "Lin 2", favorite: false, percent: 10 },
  { title: "札记", author: "", favorite: false, percent: null },
];

export function seedBrowserShelf({ entries, series }) {
  const books = entries.map(({ title, author, favorite, percent, stale }, index) => {
    const id = String(index + 1).repeat(64);
    const locator = (offset) => JSON.stringify({ schema: 1, contentVersion: id, start: { section: "ch1", offset } });
    if (percent !== null || stale) {
      localStorage.setItem(`atha.reader.progress.${id.slice(0, 16)}.v1`, JSON.stringify({
        schema: 1, contentVersion: id, locator: locator(0),
      }));
      localStorage.setItem(`atha.reader.reading.${id}.v1`, JSON.stringify({
        schema: 1, locator: locator(stale ? 1 : 0), percent: percent ?? 100, completed: Boolean(stale),
        lastReadDate: "2026-01-08", lastReadAt: Date.parse("2026-01-08T12:00:00Z") + index,
      }));
    }
    return {
      id, title, authors: author ? [author] : [], favorite, importedAt: index + 1,
      prepared: true, hasCover: false, hasCustomCover: false,
      series: index === 0 ? [series, "验收系列"] : [series],
      ...(index === 0 ? { tags: ["验收标签"], subjects: ["验收主题"] } : {}),
    };
  });
  localStorage.setItem("atha.demo.seeded.v1", "1");
  localStorage.setItem("atha.demo.books.v1", JSON.stringify(books));
}

// Produce the same titles and authors for a native picker without importing private books.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { mkdir, writeFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const [directory] = process.argv.slice(2);
  if (!directory) throw new Error("Usage: node shelf-sort.mjs <output directory>");
  await mkdir(directory, { recursive: true });
  for (const [index, { title, author }] of shelfSortSeed.entries()) {
    const chapters = Array.from({ length: 10 }, (_, i) =>
      `<section id="ch${i + 1}"><title><p>第 ${i + 1} 节</p></title><p>${title} · 原创验收样本，仅有这一页。</p></section>`,
    ).join("\n");
    await writeFile(join(directory, `${index + 1}.fb2`), `<?xml version="1.0" encoding="UTF-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
<description><title-info>${author ? `<author><first-name>${author}</first-name></author>` : ""}<book-title>${title}</book-title><lang>zh</lang><sequence name="${shelfSortSeries}" number="${index + 1}"/></title-info></description>
<body>${chapters}</body>
</FictionBook>
`, { flag: "wx" });
  }
}
