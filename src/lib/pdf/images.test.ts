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

describe("urlToDataUri: foto que a compressão não resolve (Quadro #3180, D230)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3]);
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);

  it("URL assinada que devolve application/octet-stream vira data:image/jpeg ou png pelo conteúdo (o react-pdf só lê esses dois)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob([JPEG], { type: "application/octet-stream" }) }));
    expect(await urlToDataUri("https://x/a")).toMatch(/^data:image\/jpeg;base64,/);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob([PNG], { type: "" }) }));
    expect(await urlToDataUri("https://x/b")).toMatch(/^data:image\/png;base64,/);
  });

  it("falha na compressão (canvas) devolve a imagem original, não null", async () => {
    vi.stubGlobal("document", {});
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("heic")));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob([JPEG], { type: "image/jpeg" }) }));
    expect(await urlToDataUri("https://x/c.heic")).toMatch(/^data:image\/jpeg;base64,/);
  });

  it("falha de rede passageira: a 2ª tentativa resolve; 4xx não repete", async () => {
    const f = vi.fn().mockRejectedValueOnce(new Error("net")).mockResolvedValueOnce({ ok: true, blob: async () => new Blob([JPEG], { type: "image/jpeg" }) });
    vi.stubGlobal("fetch", f);
    expect(await urlToDataUri("https://x/d", { compress: false })).toMatch(/^data:image\/jpeg/);
    expect(f).toHaveBeenCalledTimes(2);
    const g = vi.fn().mockResolvedValue({ ok: false, status: 403 });
    vi.stubGlobal("fetch", g);
    expect(await urlToDataUri("https://x/e")).toBeNull();
    expect(g).toHaveBeenCalledTimes(1);
  });
});
