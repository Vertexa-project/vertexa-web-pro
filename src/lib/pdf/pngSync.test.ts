import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { inlinePngInflate, isPngJsBrowser } from "../../../scripts/vite-png-sync";

describe("PNG dos PDFs sem Web Worker por página (D282)", () => {
  const file = resolve("node_modules/png-js/lib/png-js.browser.js");

  it("troca a descompactação do png-js instalado", () => {
    expect(isPngJsBrowser(file)).toBe(true);
    const out = inlinePngInflate(readFileSync(file, "utf8"));
    expect(out).toContain("unzlibSync(data)");
    expect(out).not.toMatch(/import \{ unzlib \}/);
  });

  it("para o build se o png-js mudar", () => {
    expect(() => inlinePngInflate("export default 1")).toThrow(/png-js mudou/);
  });
});
