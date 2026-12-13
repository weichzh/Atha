import { svelte } from "@sveltejs/vite-plugin-svelte";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  plugins: [svelte()],
  server: {
    host: "127.0.0.1",
    fs: { allow: [fileURLToPath(new URL("..", import.meta.url))] },
  },
  build: {
    target: "es2023",
    assetsInlineLimit: 0,
    rolldownOptions: {
      input: {
        index: "index.html",
        reader: "src/lib/engine/reader-engine.svelte.ts",
        snapshot: "src/lib/data/snapshot.ts",
      },
      preserveEntrySignatures: "strict",
      output: { entryFileNames: "[name].js" },
    },
  },
});
