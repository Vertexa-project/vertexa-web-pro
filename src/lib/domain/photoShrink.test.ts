import { afterEach, expect, it, vi } from "vitest";
import { fitWithin, shrinkPhoto } from "./photoShrink";

afterEach(() => vi.unstubAllGlobals());
const big = () => new File([new Uint8Array(900 * 1024)], "foto.png", { type: "image/png" });

it("mantém a proporção e nunca aumenta", () => {
  expect(fitWithin(3024, 4032)).toEqual({ width: 1536, height: 2048 });
  expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
});
it("arquivo pequeno, ou navegador que não abre a imagem, segue como veio", async () => {
  const small = new File(["x"], "a.jpg", { type: "image/jpeg" });
  expect(await shrinkPhoto(small)).toBe(small);
  const f = big();
  vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("decode")));
  expect(await shrinkPhoto(f)).toBe(f);
});
