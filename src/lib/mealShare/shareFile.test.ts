import { describe, expect, it, vi } from "vitest";

import { downloadPdf, mealShareFileName, shareOnWhatsapp, whatsappMessage, whatsappUrl, type ShareEnv } from "./shareFile";

const blob = new Blob(["%PDF-1.4"], { type: "application/pdf" });
const mk = (nav: ShareEnv["nav"]): ShareEnv & { download: ReturnType<typeof vi.fn>; open: ReturnType<typeof vi.fn> } => ({ nav, download: vi.fn(), open: vi.fn() });

describe("compartilhar o PDF", () => {
  it("usa navigator.share com o arquivo quando o aparelho aceita; não baixa nem abre wa.me", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const env = mk({ canShare: () => true, share });
    const r = await shareOnWhatsapp(blob, "plano.pdf", { patientName: "Ana Souza" }, env);
    expect(r).toEqual({ channel: "share", via: "share" });
    expect(share.mock.calls[0][0].files[0].name).toBe("plano.pdf");
    expect(env.download).not.toHaveBeenCalled();
    expect(env.open).not.toHaveBeenCalled();
  });
  it("sem suporte a arquivos: baixa e abre o wa.me com o telefone e a mensagem curta", async () => {
    const env = mk({ canShare: () => false, share: vi.fn() });
    const r = await shareOnWhatsapp(blob, "plano.pdf", { patientName: "Ana Souza", phone: "(98) 99999-0000" }, env);
    expect(r).toEqual({ channel: "whatsapp", via: "whatsapp" });
    expect(env.download).toHaveBeenCalledOnce();
    const url = env.open.mock.calls[0][0] as string;
    expect(url.startsWith("https://wa.me/5598999990000?text=")).toBe(true);
    expect(decodeURIComponent(url)).toContain("Olá, Ana!");
  });
  it("sem navigator.canShare e sem telefone: wa.me genérico", async () => {
    const env = mk(undefined);
    await shareOnWhatsapp(blob, "plano.pdf", { patientName: "" }, env);
    expect((env.open.mock.calls[0][0] as string).startsWith("https://wa.me/?text=")).toBe(true);
  });
  it("cancelar a folha de compartilhar não baixa nada", async () => {
    const env = mk({ canShare: () => true, share: vi.fn().mockRejectedValue(Object.assign(new Error("x"), { name: "AbortError" })) });
    expect(await shareOnWhatsapp(blob, "plano.pdf", { patientName: "Ana" }, env)).toEqual({ cancelled: true });
    expect(env.download).not.toHaveBeenCalled();
  });
  it("erro da folha de compartilhar cai no caminho de baixar + wa.me", async () => {
    const env = mk({ canShare: () => true, share: vi.fn().mockRejectedValue(new Error("falhou")) });
    expect((await shareOnWhatsapp(blob, "plano.pdf", { patientName: "Ana" }, env))).toMatchObject({ via: "whatsapp" });
    expect(env.download).toHaveBeenCalledOnce();
  });
  it("só baixar e nome do arquivo", () => {
    const env = mk(undefined);
    expect(downloadPdf(blob, "a.pdf", env)).toEqual({ channel: "download", via: "download" });
    expect(mealShareFileName("Ana Maria Gonçalves")).toBe("plano-alimentar-ana-maria-goncalves.pdf");
    expect(mealShareFileName("")).toBe("plano-alimentar.pdf");
    expect(whatsappMessage("")).toMatch(/^Olá! /);
    expect(whatsappUrl("123", "oi")).toBe("https://wa.me/?text=oi");
  });
});
