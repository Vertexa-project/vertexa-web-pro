import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { readSupplementsDemo } from "../../../supabase/functions/_shared/docread/supplements";
import { derivePermissions } from "@/lib/domain/disciplines";
import {
  addDaysIso, buildNotes, buildTimeLabel, correctedCount, endsOnFor, findDuplicate, importStatus, initSupplementImport, planImport, reminderFromMoment,
  setConfItem, setStartsOn, supplementImportAccess, chooseLibrary,
} from "@/lib/domain/supplementImport";
import { matchSupplement } from "@/lib/domain/supplementCatalog";
import type { Supplement } from "@/types/db";

const fx = (n: string): string[] => JSON.parse(readFileSync(`${__dirname}/../../../supabase/functions/_shared/docread/fixtures/${n}.json`, "utf8"));
const read = (n: string) => readSupplementsDemo({ pages: fx(n), isImage: false, patientName: "Mariana Teste" }, "", "");
const TODAY = "2026-12-09";
const S = (id: string, name: string, o: Partial<Supplement> = {}): Supplement => ({ id, patient_id: "p1", name, dose: null, time_label: null, order_index: 0, created_at: "", kind: "supplement", brand: null, notes: null, reminder_time: null, starts_on: null, ends_on: null, ...o } as Supplement);

// as sugestões do catálogo respondidas com "manter como no documento"
const answered = (r: ReturnType<typeof read>, today = TODAY) => r.items.reduce((s, i) => chooseLibrary(s, i, "document"), initSupplementImport(r, today));

describe("vigência", () => {
  it("60 dias a partir de hoje termina no 60º dia (início + 59); sem dias, sem fim", () => {
    expect(addDaysIso("2026-12-09", 59)).toBe("2027-02-06");
    expect(endsOnFor("2026-12-09", 60)).toBe("2027-02-06");
    expect(endsOnFor("2026-12-09", 1)).toBe("2026-12-09");
    expect(endsOnFor("2026-12-09", null)).toBeNull();
  });
});

describe("mapeamento do item lido para o cadastro de suplemento", () => {
  const result = read("suplementos-plano-guiado-mariana");
  const plan = planImport(result, initSupplementImport(result, TODAY), [], TODAY);
  const creatina = plan.find((p) => p.source.name?.startsWith("Creatina"))!;

  it("nome, dose, momento+frequência e observação batem com o cadastro manual", () => {
    expect(creatina.payload).toMatchObject({
      name: "Creatina monohidratada", dose: "6 g", timeLabel: "Junto ou próximo a uma refeição · Diariamente, inclusive sem treino",
      notes: "Se desconforto, dividir em 3 g + 3 g. Confirmar função renal.", brand: null, reminderTime: null, startsOn: null, endsOn: null,
    });
  });
  it("marca e opcional (vai para a observação, que o paciente vê)", () => {
    const o = plan.find((p) => p.source.name === "Omegafor Plus")!.payload!;
    expect(o).toMatchObject({ brand: "Vitafor", dose: "2 cápsulas", timeLabel: "Junto ao almoço" });
    expect(o.notes).toBe("Opcional. Se introduzido; conferir EPA e DHA no rótulo.");
  });
  it("manipulado: fórmula e quantidade a aviar na observação, posologia na dose, vigência pelos dias", () => {
    const m = read("suplementos-manipulado-mariana");
    const p = planImport(m, initSupplementImport(m, TODAY), [], TODAY)[0];
    expect(p.payload).toMatchObject({
      name: "Manipulado – Sono e relaxamento", dose: "1 cápsula", timeLabel: "2x ao dia", startsOn: TODAY, endsOn: "2027-02-06",
    });
    expect(p.payload!.notes).toBe("Fórmula: Magnésio quelato 300 mg + L-teanina 200 mg + Taurina 500 mg + Vitamina B6 25 mg + Melatonina 0,21 mg. Aviar 60 cápsulas. Excipiente q.s.p. 1 cápsula.");
  });
  it("lembrete só quando há horário escrito", () => {
    expect(reminderFromMoment("Às 8h")).toBe("08:00");
    expect(reminderFromMoment("às 18:30")).toBe("18:30");
    expect(reminderFromMoment("Junto ao almoço")).toBe("");
  });
  it("buildTimeLabel junta momento e frequência", () => {
    expect(buildTimeLabel("No almoço", "Diariamente")).toBe("No almoço · Diariamente");
    expect(buildTimeLabel(null, "2x ao dia")).toBe("2x ao dia");
    expect(buildTimeLabel(null, null)).toBe("");
  });
  it("observação acima de 300 caracteres é recusada (nada é cortado em silêncio)", () => {
    const st = setConfItem(initSupplementImport(result, TODAY), creatina.id, { notes: "x".repeat(301) });
    const p = planImport(result, st, [], TODAY).find((x) => x.id === creatina.id)!;
    expect(p.payload).toBeNull();
    expect(p.error).toMatch(/300/);
  });
  it("duração inválida é recusada", () => {
    const st = setConfItem(initSupplementImport(result, TODAY), creatina.id, { days: "0" });
    expect(planImport(result, st, [], TODAY).find((x) => x.id === creatina.id)!.error).toMatch(/Duração/);
  });
  it("a data de início escolhida vale para os itens com duração", () => {
    const m = read("suplementos-manipulado-mariana");
    const p = planImport(m, setStartsOn(initSupplementImport(m, TODAY), "2026-12-15"), [], TODAY)[0];
    expect(p.payload).toMatchObject({ startsOn: "2026-12-15", endsOn: "2027-02-12" });
  });
  it("buildNotes: uso contínuo entra na observação quando não há dias", () => {
    expect(buildNotes({ ...result.items[0], note: null, optional: false, actives: null, dispense: null, durationDays: null, durationText: "uso contínuo" })).toBe("Uso contínuo.");
  });
});

describe("conferência: o que libera o Confirmar", () => {
  it("item a conferir bloqueia até ser conferido ou tirado; nada some", () => {
    const r = read("suplementos-texto-chatgpt-mariana");
    let st = answered(r);
    let status = importStatus(planImport(r, st, [], TODAY));
    const loose = r.items.find((i) => i.name === null)!;
    const manipulado = r.items.find((i) => i.isCompounded)!;
    expect(status.canConfirm).toBe(false);
    expect(status.pending).toContain(loose.id);
    expect(status.pending).toContain(manipulado.id); // a conta de cápsulas não fecha
    st = setConfItem(st, loose.id, { include: false });
    st = setConfItem(st, manipulado.id, { checked: true });
    status = importStatus(planImport(r, st, [], TODAY));
    expect(status).toMatchObject({ canConfirm: true, create: 5, replace: 0, keep: 0, pending: [] });
    expect(status.hint).toMatch(/Nada foi salvo ainda: 5 itens novos/);
  });
  it("item incluído sem nome (mesmo conferido) é inválido", () => {
    const r = read("suplementos-texto-chatgpt-mariana");
    const loose = r.items.find((i) => i.name === null)!;
    const st = setConfItem(initSupplementImport(r, TODAY), loose.id, { checked: true });
    const plan = planImport(r, st, [], TODAY);
    expect(plan.find((p) => p.id === loose.id)!.error).toMatch(/nome/i);
  });
  it("lista vazia não libera", () => {
    expect(importStatus([]).canConfirm).toBe(false);
  });
  it("correctedCount conta só o que o profissional mudou", () => {
    const r = read("suplementos-plano-guiado-mariana");
    let st = initSupplementImport(r, TODAY);
    expect(correctedCount(r, st)).toBe(0);
    st = setConfItem(st, r.items[0].id, { dose: "40 g" });
    st = setConfItem(st, r.items[1].id, { checked: true });
    expect(correctedCount(r, st)).toBe(1);
  });
});

describe("item repetido", () => {
  const r = read("suplementos-plano-guiado-mariana");
  const creatina = r.items.find((i) => i.name?.startsWith("Creatina"))!;
  it("acha item ATIVO de mesmo nome (sem acento, nome mais curto ou mais longo)", () => {
    expect(findDuplicate("Creatina monohidratada", [S("a", "creatina monohidratada")], TODAY)?.id).toBe("a");
    expect(findDuplicate("Creatina monohidratada", [S("a", "Creatina")], TODAY)?.id).toBe("a");
    expect(findDuplicate("Ômega 3", [S("a", "Omega 3 (EPA/DHA)")], TODAY)?.id).toBe("a");
    expect(findDuplicate("Whey", [S("a", "Wheyzinho")], TODAY)).toBeNull();
  });
  it("item que já terminou (fim antes de hoje) não conta como duplicado", () => {
    expect(findDuplicate("Creatina", [S("a", "Creatina", { ends_on: "2026-12-08" })], TODAY)).toBeNull();
    expect(findDuplicate("Creatina", [S("a", "Creatina", { ends_on: "2026-12-09" })], TODAY)?.id).toBe("a");
  });
  it("por padrão MANTÉM o atual (não cria); 'substituir' vira atualização do item existente", () => {
    const existing = [S("ex-1", "Creatina", { dose: "5 g" })];
    let st = answered(r);
    let plan = planImport(r, st, existing, TODAY).find((p) => p.source.id === creatina.id)!;
    expect(plan).toMatchObject({ action: "skip" });
    expect(plan.duplicate?.id).toBe("ex-1");
    st = setConfItem(st, creatina.id, { onDuplicate: "replace" });
    plan = planImport(r, st, existing, TODAY).find((p) => p.source.id === creatina.id)!;
    expect(plan.action).toBe("replace");
    const status = importStatus(planImport(r, st, existing, TODAY));
    expect(status).toMatchObject({ create: 4, replace: 1, keep: 0, canConfirm: true });
  });
  it("tudo mantido = nada a gravar, não libera", () => {
    const existing = r.items.map((i, k) => S(`e${k}`, i.name!));
    const status = importStatus(planImport(r, initSupplementImport(r, TODAY), existing, TODAY));
    expect(status).toMatchObject({ create: 0, replace: 0, keep: 5, canConfirm: false });
  });
});

describe("permissão", () => {
  const perms = (d: string[]) => derivePermissions(d);
  it("nutricionista importa; sem a disciplina fica travado com o motivo", () => {
    expect(supplementImportAccess(perms(["nutricionista"]), false, [])).toMatchObject({ visible: true, canWrite: true, reason: null });
    const t = supplementImportAccess(perms(["educador_fisico"]), false, []);
    expect(t).toMatchObject({ visible: true, canWrite: false });
    expect(t.reason).toMatch(/Nutricionista/);
  });
  it("Recepção, Financeiro e Estoquista nem veem o botão (mesmo admin da disciplina certa não vale sem papel)", () => {
    for (const role of ["recepcao", "financeiro", "estoquista"]) expect(supplementImportAccess(perms(["nutricionista"]), false, [role])).toMatchObject({ visible: false, canWrite: false });
    expect(supplementImportAccess(perms(["nutricionista"]), false, ["recepcao", "medico"])).toMatchObject({ visible: true, canWrite: true });
  });
  it("carregando, nada aparece", () => {
    expect(supplementImportAccess(perms(["nutricionista"]), false, [], true).visible).toBe(false);
  });
});

describe("item fora do catálogo (Quadro #3428)", () => {
  const r = read("suplementos-plano-guiado-mariana");
  const creatina = r.items.find((i) => i.name?.startsWith("Creatina"))!;
  it("sugere o parecido, bloqueia até a resposta e nunca troca o nome sozinho", () => {
    const st = initSupplementImport(r, TODAY);
    const plan = planImport(r, st, [], TODAY);
    expect(plan.find((p) => p.id === creatina.id)).toMatchObject({ suggestion: { name: "Creatina" }, conf: { name: "Creatina monohidratada" } });
    expect(importStatus(plan)).toMatchObject({ canConfirm: false, pendingLibrary: expect.arrayContaining([creatina.id]) });
  });
  it("item que vai ficar como está (já existe e não será importado) não pede resposta do catálogo (D272)", () => {
    const active = [{ id: "x", name: "Creatina monohidratada", dose: "5 g", ends_on: null } as unknown as Supplement];
    const st = initSupplementImport(r, TODAY);
    expect(importStatus(planImport(r, st, active, TODAY)).pendingLibrary).not.toContain(creatina.id);
    expect(importStatus(planImport(r, setConfItem(st, creatina.id, { onDuplicate: "replace" }), active, TODAY)).pendingLibrary).toContain(creatina.id);
  });
  it("usar o do catálogo troca só o nome; manter volta ao escrito no documento", () => {
    let st = chooseLibrary(initSupplementImport(r, TODAY), creatina, "catalog");
    expect(st.items[creatina.id]).toMatchObject({ name: "Creatina", dose: "6 g", libraryChoice: "catalog" });
    st = chooseLibrary(st, creatina, "document");
    expect(st.items[creatina.id].name).toBe("Creatina monohidratada");
    expect(importStatus(planImport(r, answered(r), [], TODAY)).pendingLibrary).toEqual([]);
  });
  it("nome idêntico, vitamina diferente e manipulado não pedem confirmação", () => {
    expect(matchSupplement("Ômega 3")?.status).toBe("exact");
    expect(matchSupplement("Vitamina D3")?.status).toBe("exact");
    expect(matchSupplement("Vitamina C")).toBeNull();
    const m = read("suplementos-manipulado-mariana");
    expect(planImport(m, initSupplementImport(m, TODAY), [], TODAY)[0].suggestion).toBeNull();
  });
});
