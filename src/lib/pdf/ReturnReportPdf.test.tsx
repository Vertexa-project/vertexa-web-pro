import { describe, expect, it } from "vitest";
import path from "node:path";
import { writeFileSync } from "node:fs";
import { Font, pdf } from "@react-pdf/renderer";

import { ReturnReportPdf } from "./ReturnReportPdf";
import type { PlanPdfContext } from "./PlanPdfs";
import { buildReturnReportDraft, DEFAULT_MILESTONES, type ReturnReportSource } from "@/lib/domain/returnReport";
import { pdfBrandOf } from "@/lib/domain/deliveries";

const fontFile = (pkg: string, f: string) => path.join(process.cwd(), "node_modules", "@fontsource", pkg, "files", f);
Font.register({ family: "Inter", fonts: [400, 500, 600, 700].map((w) => ({ src: fontFile("inter", `inter-latin-${w}-normal.woff`), fontWeight: w })) });
Font.register({ family: "PlusJakarta", fonts: [600, 700, 800].map((w) => ({ src: fontFile("plus-jakarta-sans", `plus-jakarta-sans-latin-${w}-normal.woff`), fontWeight: w })) });

// Sem logo: o runner de teste (jsdom) não aceita o buffer de imagem do react-pdf (mesmo caso do PlanPdfs.test); a marca entra por nome e cor.
const ctx: PlanPdfContext = (() => {
  const b = pdfBrandOf({ name: "Clínica Ápice", color: "#11764A", logoUri: null });
  return { brand: { logoUri: b.logoUri, color: b.color }, clinicName: b.clinicName, patientName: "Mariana Teste", professionalName: "Dra. Teste", emittedIso: "2026-12-09" };
})();

const source: ReturnReportSource = {
  patientName: "Mariana Teste", goal: "Melhorar a saúde e a rotina", weightKg: 80, targetKg: 75, heightCm: 170,
  weights: [{ kg: 82, at: "2026-11-01T10:00:00Z" }, { kg: 80, at: "2026-12-01T10:00:00Z" }],
  exams: [{ name: "Hemograma", status: "received", orderDate: "2026-11-20T12:00:00Z" }, { name: "ECG", status: "pending", orderDate: null }],
  examDocs: [], facts: { "Plano e condutas": ["Manter a dieta atual e reavaliar em 4 semanas"], Achados: ["Hemograma dentro do esperado (valores de teste)"] },
  workout: { title: "ABC", days: [{ letter: "A", name: "Peito e tríceps", exercises: 6 }], weekBlocks: [{ name: "Caminhada", kind: "cardio", duration_seconds: 1200, intensity: "Leve", times_per_week: 3 }] },
  nutrition: { title: "Plano 1", meals: [{ name: "Café da manhã", time: "07:00", items: ["Ovos", "Pão"], calories: 400 }] },
  supplements: [{ name: "Whey", dose: "30 g", timeLabel: "Pós-treino", kind: "supplement", startsOn: null, endsOn: null, notes: null }],
  periodFrom: "2026-11-01",
};

async function render(doc: React.ReactElement): Promise<Buffer> {
  const stream = await pdf(doc as never).toBuffer();
  const chunks: Buffer[] = [];
  for await (const c of stream as unknown as AsyncIterable<Buffer>) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}
const pages = (b: Buffer): number => (b.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;

describe("PDF do relatório de retorno", () => {
  it("gera PDF válido com todas as seções e o cronograma; a clínica é a autora do arquivo", async () => {
    const content = buildReturnReportDraft(source, "2026-12-09");
    const buf = await render(<ReturnReportPdf ctx={ctx} content={content} milestones={DEFAULT_MILESTONES} />);
    expect(buf.toString("latin1", 0, 5)).toBe("%PDF-");
    expect(buf.toString("latin1")).toContain("Clínica Ápice".split("").map((c) => `\u0000${c}`).join(""));
    expect(pages(buf)).toBeGreaterThanOrEqual(1);
    if (process.env.RR_PDF_OUT) writeFileSync(path.join(process.env.RR_PDF_OUT, "relatorio-retorno.pdf"), buf);
  });
  it("sem dados e sem marcos ainda gera um PDF válido (o bloqueio é da tela, não do PDF)", async () => {
    const content = buildReturnReportDraft({ ...source, goal: null, weightKg: null, targetKg: null, heightCm: null, weights: [], exams: [], facts: {}, workout: null, nutrition: null, supplements: [] }, "2026-12-09");
    const buf = await render(<ReturnReportPdf ctx={ctx} content={content} milestones={[]} />);
    expect(buf.toString("latin1", 0, 5)).toBe("%PDF-");
  });
  it("seção desmarcada ou vazia fica fora: PDF sem a seção é menor", async () => {
    const full = buildReturnReportDraft(source, "2026-12-09");
    const cut = { ...full, sections: full.sections.map((s) => (s.key === "treino" || s.key === "alimentacao" ? { ...s, include: false } : s)) };
    const a = await render(<ReturnReportPdf ctx={ctx} content={full} milestones={DEFAULT_MILESTONES} />);
    const b = await render(<ReturnReportPdf ctx={ctx} content={cut} milestones={DEFAULT_MILESTONES} />);
    expect(b.length).toBeLessThan(a.length);
  });
});
