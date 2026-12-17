// Compila o laboratório com a MESMA configuração do site (vite.config.ts: manualChunks, minificação, aliases), só trocando a entrada.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vite";

import base from "../../vite.config";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export default defineConfig((env) => {
  const b = typeof base === "function" ? base(env) : base;
  return mergeConfig(b, {
    root,
    base: "/__lab/",
    build: { sourcemap: false, outDir: process.env.LAB_OUT, emptyOutDir: true, rollupOptions: { input: path.resolve(root, "scripts/pdf-browser/lab.html") } },
  });
});
