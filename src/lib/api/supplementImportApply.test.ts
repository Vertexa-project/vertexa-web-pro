import { describe, expect, it, vi } from "vitest";

import { readSupplementsDemo } from "../../../supabase/functions/_shared/docread/supplements";
import { ConferenceBlockedError } from "@/lib/api/docImportConfirm";
import { confirmSupplementImport, discardSupplementImport, freshApplyProgress, type ApplyArgs, type ApplyDeps } from "@/lib/api/supplementImportApply";
import { WriteForbiddenError } from "@/lib/domain/disciplines";
import { chooseLibrary, initSupplementImport, planImport, setConfItem } from "@/lib/domain/supplementImport";
import type { Supplement } from "@/types/db";

const TODAY = "2026-12-09";
const PAGES = ["Suplemento Dose e momento", "Whey protein 30 g após o treino", "Creatina monohidratada 6 g diariamente, junto ao almoço por 60 dias"];
const result = readSupplementsDemo({ pages: PAGES, isImage: false }, "", "");
const existing = [{ id: "ex-1", name: "Creatina", dose: "5 g", ends_on: null } as Supplement];

function deps(over: Partial<ApplyDeps> = {}): ApplyDeps & { create: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn>; resolve: ReturnType<typeof vi.fn>; registerDocument: ReturnType<typeof vi.fn> } {
  return {
    create: vi.fn().mockResolvedValue({}), update: vi.fn().mockResolvedValue({}), registerDocument: vi.fn().mockResolvedValue({ id: "doc-1" }),
    resolve: vi.fn().mockResolvedValue({ ok: true }), removeObject: vi.fn().mockResolvedValue(undefined), ...over,
  } as never;
}
function args(over: Partial<ApplyArgs> = {}, ex: Supplement[] = []): ApplyArgs {
  // sugestões do catálogo respondidas com "manter como no documento"
  const state = result.items.reduce((s, i) => chooseLibrary(s, i, "document"), initSupplementImport(result, TODAY));
  return { patientId: "pat-1", professionalId: "pro-1", canWrite: true, readId: "read-1", path: "pat-1/doc.pdf", mime: "application/pdf", size: 10, result, state, planned: planImport(result, state, ex, TODAY), today: TODAY, ...over };
}

describe("confirmSupplementImport", () => {
  it("cria cada item pelo cadastro manual (tipo suplemento, vigência) e guarda o PDF em Documentos", async () => {
    const d = deps();
    const out = await confirmSupplementImport(args(), freshApplyProgress(), d);
    expect(d.create).toHaveBeenCalledTimes(2);
    expect(d.create.mock.calls[0][0]).toMatchObject({ patientId: "pat-1", kind: "supplement", name: "Whey protein", dose: "30 g", timeLabel: "Após o treino" });
    expect(d.create.mock.calls[1][0]).toMatchObject({ name: "Creatina monohidratada", dose: "6 g", timeLabel: "Junto ao almoço · Diariamente", startsOn: TODAY, endsOn: "2027-02-06" });
    expect(d.registerDocument).toHaveBeenCalledWith(expect.objectContaining({ path: "pat-1/doc.pdf", kind: "report", uploadedByProfessionalId: "pro-1" }));
    expect(d.resolve).toHaveBeenCalledWith("read-1", "confirmado", { fieldsCorrected: 0, documentId: "doc-1" });
    expect(out).toMatchObject({ created: 2, replaced: 0, kept: 0 });
    await expect(out.traced).resolves.toBe(true);
  });
  it("texto colado: sem arquivo, não registra documento", async () => {
    const d = deps();
    await confirmSupplementImport(args({ path: null, mime: null, size: null }), freshApplyProgress(), d);
    expect(d.registerDocument).not.toHaveBeenCalled();
    expect(d.resolve).toHaveBeenCalledWith("read-1", "confirmado", { fieldsCorrected: 0, documentId: null });
  });
  it("duplicado: manter não grava; substituir ATUALIZA o item existente em vez de criar outro", async () => {
    const d1 = deps();
    const keep = await confirmSupplementImport(args({}, existing), freshApplyProgress(), d1);
    expect(d1.create).toHaveBeenCalledTimes(1);
    expect(d1.update).not.toHaveBeenCalled();
    expect(keep).toMatchObject({ created: 1, replaced: 0, kept: 1 });

    const d2 = deps();
    const base = args({}, existing);
    const creatinaId = result.items.find((i) => i.name?.startsWith("Creatina"))!.id;
    const state = setConfItem(base.state, creatinaId, { onDuplicate: "replace" });
    const out = await confirmSupplementImport({ ...base, state, planned: planImport(result, state, existing, TODAY) }, freshApplyProgress(), d2);
    expect(d2.update).toHaveBeenCalledWith(expect.objectContaining({ id: "ex-1", name: "Creatina monohidratada", dose: "6 g", endsOn: "2027-02-06" }));
    expect(d2.create).toHaveBeenCalledTimes(1);
    expect(out).toMatchObject({ created: 1, replaced: 1 });
  });
  it("item tirado da lista não é criado", async () => {
    const d = deps();
    const base = args();
    const state = setConfItem(base.state, result.items[0].id, { include: false });
    await confirmSupplementImport({ ...base, state, planned: planImport(result, state, [], TODAY) }, freshApplyProgress(), d);
    expect(d.create).toHaveBeenCalledTimes(1);
    expect(d.create.mock.calls[0][0]).toMatchObject({ name: "Creatina monohidratada" });
  });
  it("sem a disciplina não grava nada; conferência pendente também bloqueia", async () => {
    const d = deps();
    await expect(confirmSupplementImport(args({ canWrite: false }), freshApplyProgress(), d)).rejects.toBeInstanceOf(WriteForbiddenError);
    const pend = readSupplementsDemo({ pages: ["Frase sem nada de suplemento"], isImage: false }, "", "");
    const st = initSupplementImport(pend, TODAY);
    await expect(confirmSupplementImport(args({ result: pend, state: st, planned: planImport(pend, st, [], TODAY) }), freshApplyProgress(), d)).rejects.toBeInstanceOf(ConferenceBlockedError);
    expect(d.create).not.toHaveBeenCalled();
    expect(d.update).not.toHaveBeenCalled();
  });
  it("falha no meio: ao repetir, só cria o que faltou (nunca duplica)", async () => {
    const d = deps({ create: vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("rede")).mockResolvedValue({}) });
    const progress = freshApplyProgress();
    await expect(confirmSupplementImport(args(), progress, d)).rejects.toThrow("rede");
    expect(progress.done.size).toBe(1);
    await confirmSupplementImport(args(), progress, d);
    expect(d.create).toHaveBeenCalledTimes(3); // 1 ok + 1 falha + 1 retomada (só o segundo item)
    expect(d.create.mock.calls[2][0]).toMatchObject({ name: "Creatina monohidratada" });
  });
  it("rastro que falha não desfaz a gravação", async () => {
    const d = deps({ resolve: vi.fn().mockRejectedValue(new Error("x")) });
    const out = await confirmSupplementImport(args(), freshApplyProgress(), d);
    await expect(out.traced).resolves.toBe(false);
  });
});

describe("discardSupplementImport", () => {
  it("só o rastro e a remoção do arquivo; nada é criado", async () => {
    const d = deps();
    await discardSupplementImport("read-1", "pat-1/doc.pdf", d);
    expect(d.resolve).toHaveBeenCalledWith("read-1", "descartado");
    expect(d.removeObject).toHaveBeenCalledWith("pat-1/doc.pdf");
    expect(d.create).not.toHaveBeenCalled();
  });
  it("texto colado não tem arquivo para remover", async () => {
    const d = deps();
    await discardSupplementImport("read-1", null, d);
    expect(d.removeObject).not.toHaveBeenCalled();
  });
});
