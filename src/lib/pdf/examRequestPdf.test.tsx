import { beforeEach, describe, expect, it, vi } from "vitest";
import { pdf } from "@react-pdf/renderer";

import type { DocFull } from "@/lib/api/clinicalDocs";
import type { IssuedExamBlock } from "@/lib/domain/examRequest";

const h = vi.hoisted(() => ({ getExamBlocks: vi.fn(), getExamLayout: vi.fn(async (): Promise<string | null> => null) }));
vi.mock("@/lib/api/examRequest", () => ({ getExamBlocks: h.getExamBlocks, getExamLayout: h.getExamLayout }));

import { ExamRequestPdf, EXAM_PDF_NOTICE } from "./ExamRequestPdf";
import { buildClinicalDocumentPdf } from "./generateClinicalDocumentPdf";
import { registerDiskFonts } from "./preview/diskFonts";

registerDiskFonts();

const DOC: DocFull = {
  id: "d1", clinic_id: "c1", patient_id: "p1", patient_name: "Paciente Fictício", encounter_id: null, appointment_id: null, doc_type: "exames", title: "Pedido de exames (2 exames)",
  signed_at: "2026-12-09T15:00:00Z", professional_name: "Profissional Fictício", professional_registry: "CRM-SP 000001", provider: "demo", is_demo: true, sncr_number: null, item_count: 2,
  invalidated: false, invalidated_at: null, invalidated_reason: null, resend_count: 0, content: "1. MAPA", clinic_name: "Clínica Fictícia", content_hash: "b".repeat(64), items: [],
  patient: { name: "Paciente Fictício", birth_date: "1990-05-17", cpf: null, address: null },
  professional: { name: "Profissional Fictício", registry_number: "CRM-SP 000001", specialty: "Medicina do esporte" },
};
const BLOCKS: IssuedExamBlock[] = [
  { position: 1, title: "MAPA de 24 horas", requests: "MAPA de 24 horas.", justification: "Paciente em acompanhamento para controle de peso.", cids: [{ code: "Z13.6", label: "Rastreamento cardiovascular" }], orientations: ["Tomar banho antes.", "Não molhar o aparelho."] },
  { position: 2, title: "Ecocardiograma", requests: "Ecocardiograma transtorácico com Doppler.", justification: "Avaliação pré-participação esportiva.", cids: [], orientations: [] },
];

async function bytesOf(node: React.ReactElement): Promise<Buffer> {
  const stream = await pdf(node).toBuffer();
  const chunks: Buffer[] = [];
  for await (const c of stream as unknown as AsyncIterable<Buffer>) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}
const blobBytes = (b: Blob) => new Promise<Buffer>((res, rej) => { const r = new FileReader(); r.onload = () => res(Buffer.from(r.result as ArrayBuffer)); r.onerror = () => rej(r.error); r.readAsArrayBuffer(b); });
const pages = (b: Buffer) => (b.toString("latin1").match(/\/Type \/Page\b(?!s)/g) ?? []).length;

beforeEach(() => h.getExamBlocks.mockReset());

describe("PDF do pedido de exames", () => {
  it("gera um PDF válido com um exame por página", async () => {
    const b = await bytesOf(<ExamRequestPdf doc={DOC} blocks={BLOCKS} />);
    expect(b.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pages(b)).toBe(2);
  });
  it("um exame só = uma página; exame sem CID nem orientação também gera", async () => {
    expect(pages(await bytesOf(<ExamRequestPdf doc={DOC} blocks={[BLOCKS[1]!]} />))).toBe(1);
  });
  it("lista grande (exames de sangue) quebra em mais de uma página sem perder o exame", async () => {
    const long: IssuedExamBlock = { ...BLOCKS[0]!, requests: Array.from({ length: 160 }, (_, i) => `Exame laboratorial número ${i + 1};`).join(" ") };
    expect(pages(await bytesOf(<ExamRequestPdf doc={DOC} blocks={[long]} />))).toBeGreaterThan(1);
  });
  it("tudo junto: dois exames curtos na mesma folha; muitos exames passam de folha sem sumir", async () => {
    expect(pages(await bytesOf(<ExamRequestPdf doc={DOC} blocks={BLOCKS} layout="together" />))).toBe(1);
    const many = Array.from({ length: 12 }, (_, i) => ({ ...BLOCKS[0]!, position: i + 1, title: `Exame ${i + 1}` }));
    const n = pages(await bytesOf(<ExamRequestPdf doc={DOC} blocks={many} layout="together" />));
    expect(n).toBeGreaterThan(1);
    expect(n).toBeLessThan(12);
  });
  it("avisa no rodapé que não tem assinatura digital", () => {
    expect(EXAM_PDF_NOTICE).toMatch(/sem assinatura digital/);
    expect(EXAM_PDF_NOTICE).toMatch(/CFM\/Memed/);
  });
  it("documento de exames emitido pelos modelos usa o PDF da solicitação; os demais seguem o PDF comum", async () => {
    h.getExamBlocks.mockResolvedValue(BLOCKS);
    const blob = await buildClinicalDocumentPdf(DOC);
    expect(h.getExamBlocks).toHaveBeenCalledWith("d1");
    expect(pages(await blobBytes(blob))).toBe(2);
    // baixado depois em Documentos: sai como foi emitido
    h.getExamLayout.mockResolvedValueOnce("together");
    expect(pages(await blobBytes(await buildClinicalDocumentPdf(DOC)))).toBe(1);
    h.getExamBlocks.mockClear();
    await buildClinicalDocumentPdf({ ...DOC, doc_type: "atestado", content: "Repouso." });
    expect(h.getExamBlocks).not.toHaveBeenCalled();
  });
  it("exames antigos (sem blocos) continuam no PDF comum, e falha ao ler os blocos não derruba o download", async () => {
    h.getExamBlocks.mockResolvedValueOnce([]);
    expect(pages(await blobBytes(await buildClinicalDocumentPdf(DOC)))).toBe(1);
    h.getExamBlocks.mockRejectedValueOnce(new Error("x"));
    expect(pages(await blobBytes(await buildClinicalDocumentPdf(DOC)))).toBe(1);
  });
});
