import { describe, expect, it } from "vitest";
import path from "node:path";
import { Font, pdf } from "@react-pdf/renderer";

import { AgendaReportPdf, agendaListPdf } from "./AgendaReportPdf";
import type { PlanPdfContext } from "./PlanPdfs";
import type { ReportList, ReportSummary } from "@/lib/domain/agendaReports";
import { pdfBrandOf } from "@/lib/domain/deliveries";

const fontFile = (pkg: string, f: string) => path.join(process.cwd(), "node_modules", "@fontsource", pkg, "files", f);
Font.register({ family: "Inter", fonts: [400, 500, 600, 700].map((w) => ({ src: fontFile("inter", `inter-latin-${w}-normal.woff`), fontWeight: w })) });
Font.register({ family: "PlusJakarta", fonts: [600, 700, 800].map((w) => ({ src: fontFile("plus-jakarta-sans", `plus-jakarta-sans-latin-${w}-normal.woff`), fontWeight: w })) });

const ctx: PlanPdfContext = (() => {
  const b = pdfBrandOf({ name: "Clínica Ápice", color: "#11764A", logoUri: null });
  return { brand: { logoUri: b.logoUri, color: b.color }, clinicName: b.clinicName, patientName: "Relatório da agenda", professionalName: null, emittedIso: "2026-12-10" };
})();
const summary = (v: boolean): ReportSummary => ({
  can_values: v, from: "2026-12-01", to: "2026-12-31",
  totals: { total: 10, realizada: 7, faltou: 1, cancelada_profissional: 1, cancelada_paciente: 1, a_vir: 2, sem_desfecho: 0, em_consulta: 0, realizada_sem_servico: 0, no_show_rate: 12.5, cancel_rate: 20, earned_cents: v ? 145000 : null, forecast_cents: v ? 55000 : null },
  by_unit: [{ id: "u1", name: "Consultório", total: 10, realizada: 7, faltou: 1, cancelada_profissional: 1, cancelada_paciente: 1, earned_cents: v ? 145000 : null, forecast_cents: v ? 55000 : null }],
  by_service: [{ id: "s1", name: "Clínica Médica", total: 10, realizada: 7, faltou: 1, canceladas: 2, earned_cents: v ? 145000 : null }],
  by_day: Array.from({ length: 40 }, (_, i) => ({ day: `2026-12-${String(i % 28 + 1).padStart(2, "0")}`, total: 1, realizada: 1, faltou: 0, canceladas: 0, earned_cents: v ? 70000 : null })),
});
async function render(doc: React.ReactElement): Promise<Buffer> {
  const stream = await pdf(doc as never).toBuffer();
  const chunks: Buffer[] = [];
  for await (const c of stream as unknown as AsyncIterable<Buffer>) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}

describe("PDF do resumo da agenda", () => {
  it("gera um PDF válido com a marca da clínica, com valores", async () => {
    const buf = await render(<AgendaReportPdf ctx={ctx} summary={summary(true)} unitName="Todos os locais" professionalName="Todos os profissionais" />);
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(buf.length).toBeGreaterThan(3000);
  });
  it("sem valores (Recepção) também gera", async () => {
    const buf = await render(<AgendaReportPdf ctx={ctx} summary={summary(false)} unitName="Consultório" professionalName="Dra. Juliana" />);
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
  });
  const list = (v: boolean, n = 3): ReportList => ({
    can_values: v, truncated: false,
    rows: Array.from({ length: n }, (_, i) => ({ id: `a${i}`, starts_at: "2026-12-11T13:30:00Z", patient_name: i === 0 ? "Maria (pedido pela página)" : `Paciente ${i}`, unit_name: "Consultório", service_name: "Clínica Médica", situation: "agendada" as const, value_cents: v ? 70000 : null })),
  });
  const pages = (b: Buffer) => (b.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;
  it("lista de consultas: colunas do CSV, nome do solicitante e valor só com permissão", () => {
    const withV = agendaListPdf(list(true));
    expect(withV.columns.map((c) => c.label)).toEqual(["Data", "Hora", "Paciente", "Local", "Serviço", "Situação", "Valor"]);
    expect(withV.rows[0].c2).toBe("Maria (pedido pela página)");
    expect(withV.rows[0].c1).toBe("10:30");
    expect(withV.rows[0].c6).toContain("700");
    const noV = agendaListPdf(list(false));
    expect(noV.columns.map((c) => c.label)).not.toContain("Valor");
    expect(JSON.stringify(noV.rows)).not.toMatch(/R\$/);
  });
  it("o PDF com a lista tem mais páginas e pagina uma lista longa", async () => {
    const base = await render(<AgendaReportPdf ctx={ctx} summary={summary(true)} unitName="x" professionalName="y" />);
    const curta = await render(<AgendaReportPdf ctx={ctx} summary={summary(true)} unitName="x" professionalName="y" list={list(true, 5)} />);
    const longa = await render(<AgendaReportPdf ctx={ctx} summary={summary(true)} unitName="x" professionalName="y" list={list(true, 300)} />);
    expect(curta.length).toBeGreaterThan(base.length);
    expect(pages(longa)).toBeGreaterThan(pages(curta) + 3);
  }, 60000);
});
