import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// jsdom não calcula layout. Medido em navegador (D262): sem `relative`, o input de arquivo oculto esticava a página em até 7311 px.
it.each(["AppShell", "PlatformShell"])("%s: a área que rola prende os elementos absolutos", (f) => {
  expect(readFileSync(`src/layouts/${f}.tsx`, "utf8")).toMatch(/<main className="relative flex-1 overflow-y-auto">/);
});
