import { describe, expect, it } from "vitest";

import type { EncounterListItem } from "@/lib/api/clinical";
import type { DocRow } from "@/lib/api/clinicalDocs";
import {
  activityItems,
  addendumItem,
  assessmentItem,
  clinicalDocItem,
  countByType,
  diagnosisOptions,
  recordText,
  encounterItem,
  examOrderItem,
  fileItem,
  filterHistory,
  importOriginItem,
  monthLabel,
  pageOf,
  periodRange,
  periodText,
  printableEncounters,
  sortHistory,
  weightItem,
  EMPTY_FILTER,
  type HistoryItem,
} from "./patientHistory";

const NOW = new Date("2026-12-09T15:00:00Z");

const enc = (o: Partial<EncounterListItem> = {}): EncounterListItem => ({
  id: "e1", status: "finalizado", started_at: "2026-12-01T13:00:00Z", ended_at: null, finalized_at: "2026-12-01T14:00:00Z",
  professional_name: "Profissional Fictício", is_demo: false, agreements_sent_at: null, kind: "inicial",
  template_name: "Prontuário padrão", template_version: 2, reused: false, ...o,
});
const doc = (o: Partial<DocRow> = {}): DocRow => ({
  id: "d1", clinic_id: "c", patient_id: "p", patient_name: null, encounter_id: null, appointment_id: null, doc_type: "receita", title: "Receita de teste",
  signed_at: "2026-12-03T12:00:00Z", professional_name: "Profissional Fictício", professional_registry: null, provider: "demo", is_demo: true, sncr_number: null,
  item_count: 2, invalidated: false, invalidated_at: null, invalidated_reason: null, resend_count: 0, ...o,
});

describe("mapeamento de tipos", () => {
  it("atendimento: título pelo tipo, modelo e profissional no resumo, selos de situação", () => {
    const i = encounterItem(enc({ kind: "retorno", is_demo: true, reused: true }));
    expect(i).toMatchObject({ type: "modelo", title: "Consulta em 01/12/2026", summary: "1 de dezembro de 2026 · 10:00 · Profissional Fictício", action: { kind: "encounter", encounterId: "e1" } });
    expect(i.badges).toEqual(["Finalizado", "Retorno", "Demonstração", "Com dados da consulta anterior"]);
    expect(i.encounter).toEqual({ id: "e1", finalized: true, templateName: "Prontuário padrão", startedAt: "2026-12-01T13:00:00Z" });
    expect(encounterItem(enc({ template_name: null })).type).toBe("textolivre");
    expect(encounterItem(enc({ status: "rascunho" })).encounter?.finalized).toBe(false);
  });
  it("documento clínico: receita, exames e atestado/relatório caem em tipos diferentes", () => {
    expect(clinicalDocItem(doc()).type).toBe("receita");
    expect(clinicalDocItem(doc({ doc_type: "exames" })).type).toBe("exame");
    expect(clinicalDocItem(doc({ doc_type: "atestado" })).type).toBe("arquivo");
    expect(clinicalDocItem(doc({ doc_type: "relatorio" })).type).toBe("arquivo");
    const r = clinicalDocItem(doc({ invalidated: true }));
    expect(r.badges).toEqual(["Demonstração", "Invalidado"]);
    expect(r.summary).toBe("Receita · 2 itens · Profissional Fictício");
    expect(r.action).toEqual({ kind: "document", documentId: "d1" });
  });
  it("adendo vira nota ligada ao atendimento, com a data do atendimento", () => {
    const n = addendumItem({ id: "a1", encounter_id: "e1", text: "x ".repeat(200), created_at: "2026-12-02T10:00:00Z", author: "Dra. Teste" }, "2026-12-01T13:00:00Z");
    expect(n).toMatchObject({ type: "nota", title: "Adendo ao atendimento de 01/12/2026", author: "Dra. Teste", action: { kind: "encounter", encounterId: "e1" } });
    expect(n.summary.length).toBeLessThanOrEqual(160);
    expect(n.summary.endsWith("…")).toBe(true);
  });
  it("pedido da fila só aparece se NÃO tem documento emitido (sem duplicar)", () => {
    const base = { id: "o1", title: null, created_at: "2026-12-04T10:00:00Z", items: [{ name: "Glicemia", status: "received" as const }, { name: "TSH", status: "pending" as const }] };
    expect(examOrderItem({ ...base, document_id: "d9" })).toBeNull();
    const i = examOrderItem({ ...base, document_id: null });
    expect(i).toMatchObject({ type: "exame", title: "Pedido de exames", summary: "Glicemia, TSH · 1 de 2 recebidos", action: null });
  });
  it("arquivo enviado: exame vira Exames, o resto Documentos; abre pelo caminho do arquivo", () => {
    const f = { id: "f1", patient_id: "p", uploaded_by_role: "professional" as const, uploaded_by_professional_id: null, kind: "exam", title: "arquivo-123.pdf", exam_name: "Hemograma", file_path: "p/a.pdf", mime_type: null, file_size_bytes: null, uploaded_at: "2026-12-05T10:00:00Z", created_at: "2026-12-05T10:00:00Z", uploaded_by_name: "Dr. Teste" };
    expect(fileItem(f)).toMatchObject({ type: "exame", title: "Hemograma", summary: "Exame enviado · por Dr. Teste", action: { kind: "file", filePath: "p/a.pdf" } });
    expect(fileItem({ ...f, kind: "other", title: null, uploaded_by_role: "patient", uploaded_by_name: null })).toMatchObject({ type: "arquivo", title: "Arquivo enviado", summary: "Arquivo enviado · por Paciente" });
  });
  it("medidas: peso (rejeitado fica de fora) e avaliação corporal", () => {
    const w = { id: "w1", patient_id: "p", weight_kg: 82.4, measured_at: "2026-12-06T10:00:00Z", source: "app", created_at: "2026-12-06T10:00:00Z" };
    expect(weightItem(w)).toMatchObject({ type: "medida", title: "Peso: 82,4 kg", summary: "Informado pelo paciente no app" });
    expect(weightItem({ ...w, review_status: "rejected" })).toBeNull();
    expect(weightItem({ ...w, source: "web", review_status: "pending" })?.badges).toEqual(["Aguardando conferência"]);
    const a = assessmentItem({ id: "b1", patient_id: "p", professional_id: null, assessed_at: null, method: "dexa", weight: 80, body_fat_pct: 25.5, measurements: null, document_url: null, created_at: "2026-12-07T10:00:00Z" });
    expect(a).toMatchObject({ type: "medida", at: "2026-12-07T10:00:00Z", title: "Avaliação corporal · DEXA", summary: "Peso 80 kg · Gordura 25,5%" });
  });
  it("atividade do app: peso e documento assinado saem (já vêm de outras fontes); hábitos do dia agrupam", () => {
    const ev = (id: string, type: string, at: string, payload: Record<string, unknown> | null = null) => ({ id, patient_id: "p", type, payload, created_at: at });
    const items = activityItems([
      ev("1", "weight_logged", "2026-12-06T10:00:00Z"),
      ev("2", "document_signed", "2026-12-06T11:00:00Z"),
      ev("3", "hydration_logged", "2026-12-06T12:00:00Z", { liters: 0.5 }),
      ev("4", "hydration_logged", "2026-12-06T13:00:00Z", { liters: 0.5 }),
      ev("5", "workout_checked", "2026-12-06T14:00:00Z"),
    ]);
    expect(items.map((i) => i.title)).toEqual(["Treino concluído", "Hábitos do dia"]);
    expect(items.every((i) => i.type === "atividade")).toBe(true);
    expect(importOriginItem({ source_filename: "lista.csv", imported_at: "2026-11-01T10:00:00Z" })).toMatchObject({ type: "atividade", title: "Importado de lista.csv" });
    expect(importOriginItem({ source_filename: "doctoralia:c5c974d1-aac3-4f7a-af7b-61c346cd6d63", imported_at: "2026-12-19T00:47:00Z" })).toMatchObject({
      title: "Importado da Doctoralia",
      summary: "Cadastro trazido da Doctoralia.",
    });
  });
});

describe("texto do prontuário e filtro de diagnóstico", () => {
  const withRec = (id: string, at: string, diagnoses: string[]) => ({ ...encounterItem(enc({ id, started_at: at })), body: "x", diagnoses });
  it("recordText: uma linha por campo e diagnósticos pelos rótulos de hipótese/CID", () => {
    const r = recordText([
      { title: "Queixa", rows: [{ label: "Queixa principal", lines: ["Cansaço"] }] },
      { title: "Conduta", rows: [{ label: "Hipóteses diagnósticas", lines: ["- Hipotireoidismo", "• Anemia"] }, { label: "Plano", lines: ["a", "b"] }] },
    ]);
    expect(r.body).toBe("Queixa principal: Cansaço\nHipóteses diagnósticas: - Hipotireoidismo; • Anemia\nPlano: a; b");
    expect(r.diagnoses).toEqual(["Hipotireoidismo", "Anemia"]);
  });
  it("opções em ordem alfabética sem repetir; filtro deixa só atendimentos com aquele diagnóstico (e o PDF segue o filtro)", () => {
    const items = [withRec("a", "2026-12-01T13:00:00Z", ["Anemia", "Obesidade"]), withRec("b", "2026-12-02T13:00:00Z", ["Obesidade"]), clinicalDocItem(doc())];
    expect(diagnosisOptions(items)).toEqual(["Anemia", "Obesidade"]);
    expect(filterHistory(items, { ...EMPTY_FILTER, diagnosis: "Anemia" }).map((i) => i.key)).toEqual(["enc-a"]);
    expect(printableEncounters(items, { ...EMPTY_FILTER, diagnosis: "Obesidade" }).map((i) => i.key)).toEqual(["enc-b", "enc-a"]);
  });
});

describe("ordenação, filtros e paginação", () => {
  const items: HistoryItem[] = sortHistory([
    encounterItem(enc({ id: "e-old", started_at: "2026-10-01T13:00:00Z" })),
    clinicalDocItem(doc({ id: "d-new", signed_at: "2026-12-08T13:00:00Z" })),
    encounterItem(enc({ id: "e-mid", started_at: "2026-11-20T13:00:00Z" })),
    encounterItem(enc({ id: "e-draft", started_at: "2026-12-05T13:00:00Z", status: "rascunho" })),
    clinicalDocItem(doc({ id: "d-exam", doc_type: "exames", signed_at: "2026-12-02T13:00:00Z" })),
  ]);
  it("mais novo em cima; empate de data desempata por chave (estável)", () => {
    expect(items.map((i) => i.key)).toEqual(["doc-d-new", "enc-e-draft", "doc-d-exam", "enc-e-mid", "enc-e-old"]);
    const same = sortHistory([doc({ id: "b" }), doc({ id: "a" })].map(clinicalDocItem));
    expect(same.map((i) => i.key)).toEqual(["doc-a", "doc-b"]);
  });
  it("filtro por tipo (um ou vários) e vazio = tudo", () => {
    expect(filterHistory(items, EMPTY_FILTER, NOW)).toHaveLength(5);
    expect(filterHistory(items, { ...EMPTY_FILTER, types: ["receita"] }, NOW).map((i) => i.key)).toEqual(["doc-d-new"]);
    expect(filterHistory(items, { ...EMPTY_FILTER, types: ["modelo", "exame"] }, NOW)).toHaveLength(4);
  });
  it("filtro por período: últimos 30 dias, 90 dias e datas escolhidas (limites inclusivos, dia de Brasília)", () => {
    expect(filterHistory(items, { types: [], period: "30d" }, NOW).map((i) => i.key)).toEqual(["doc-d-new", "enc-e-draft", "doc-d-exam", "enc-e-mid"]);
    expect(filterHistory(items, { types: [], period: "90d" }, NOW)).toHaveLength(5);
    const custom = filterHistory(items, { types: [], period: "custom", from: "2026-12-02", to: "2026-12-05" }, NOW);
    expect(custom.map((i) => i.key)).toEqual(["enc-e-draft", "doc-d-exam"]);
    // 00:30 UTC do dia 6 ainda é dia 5 em Brasília
    const late = clinicalDocItem(doc({ id: "late", signed_at: "2026-12-06T00:30:00Z" }));
    expect(filterHistory([late], { types: [], period: "custom", from: "2026-12-05", to: "2026-12-05" })).toHaveLength(1);
    expect(periodRange({ period: "custom", from: "", to: "" })).toEqual({ from: null, to: null });
  });
  it("contagem por tipo respeita o período (não o tipo)", () => {
    const c = countByType(items, { types: ["receita"], period: "30d" }, NOW);
    expect(c.modelo).toBe(2);
    expect(c.receita).toBe(1);
    expect(c.exame).toBe(1);
    expect(c.nota).toBe(0);
  });
  it("contagem por tipo respeita o diagnóstico escolhido (D169)", () => {
    const c = countByType(items, { types: [], period: "all", diagnosis: "__nenhum__" }, NOW);
    expect(Object.values(c).every((n) => n === 0)).toBe(true);
    const all = countByType(items, { types: [], period: "all" }, NOW);
    expect(Object.values(all).some((n) => n > 0)).toBe(true);
  });
  it("imprimir: só atendimentos finalizados do período, ignorando o filtro de tipo", () => {
    const p = printableEncounters(items, { types: ["receita"], period: "30d" }, NOW);
    expect(p.map((i) => i.key)).toEqual(["enc-e-mid"]);
    expect(printableEncounters(items, EMPTY_FILTER, NOW).map((i) => i.key)).toEqual(["enc-e-mid", "enc-e-old"]);
  });
  it("texto do período e título do mês", () => {
    expect(periodText(EMPTY_FILTER)).toBe("Todo o período");
    expect(periodText({ types: [], period: "custom", from: "2026-12-02", to: "2026-12-05" })).toBe("02/12/2026 a 05/12/2026");
    expect(periodText({ types: [], period: "custom", from: "2026-12-02" })).toBe("A partir de 02/12/2026");
    expect(periodText({ types: [], period: "30d" }, NOW)).toBe("A partir de 10/11/2026"); // 30 dias contando hoje (D268)
    expect(monthLabel("2026-12-09T15:00:00Z")).toBe("dezembro de 2026");
  });
  it("paginação: 30 por vez, 'carregar mais' soma páginas", () => {
    const list = Array.from({ length: 65 }, (_, i) => i);
    expect(pageOf(list, 1)).toMatchObject({ hasMore: true, remaining: 35 });
    expect(pageOf(list, 1).shown).toHaveLength(30);
    expect(pageOf(list, 3)).toMatchObject({ hasMore: false, remaining: 0 });
    expect(pageOf(list, 3).shown).toHaveLength(65);
  });
});
