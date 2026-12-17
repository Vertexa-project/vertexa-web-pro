import { afterEach, describe, expect, it, vi } from "vitest";

import { urlToDataUri } from "./images";

describe("urlToDataUri", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("data URI passa direto; sem URL devolve null", async () => {
    expect(await urlToDataUri("data:image/png;base64,AAAA")).toBe("data:image/png;base64,AAAA");
    expect(await urlToDataUri(null)).toBeNull();
  });

  it("falha de rede ou resposta ruim devolve null, sem derrubar o relatório", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    expect(await urlToDataUri("https://x/y.jpg")).toBeNull();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("cors")));
    expect(await urlToDataUri("https://x/y.jpg")).toBeNull();
  });

  it("foto: passa pela compressão (sem canvas no teste cai para o original) e vira data URI", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["abc"], { type: "image/jpeg" }) }));
    const uri = await urlToDataUri("https://x/foto.jpg");
    expect(uri).toMatch(/^data:image\/jpeg;base64,/);
    expect(await urlToDataUri("https://x/logo.png", { compress: false })).toMatch(/^data:/);
  });
});
