import { describe, expect, it } from "vitest";
import { pdf } from "@react-pdf/renderer";

import { AgendaReportPdf, agendaListPdf, listPages } from "./AgendaReportPdf";
import type { PlanPdfContext } from "./PlanPdfs";
import type { ReportList, ReportSummary } from "@/lib/domain/agendaReports";
import { pdfBrandOf } from "@/lib/domain/deliveries";
import { reportExtras, rowExtras } from "@/lib/domain/agendaReports.fixtures";
import { registerDiskFonts } from "./preview/diskFonts";

registerDiskFonts();

const ctx: PlanPdfContext = (() => {
  const b = pdfBrandOf({ name: "Clínica Ápice", color: "#11764A", logoUri: null });
  return { brand: { logoUri: b.logoUri, color: b.color }, clinicName: b.clinicName, patientName: "Relatório da agenda", professionalName: null, emittedIso: "2026-12-10" };
})();
const summary = (v: boolean): ReportSummary => ({
  can_values: v, from: "2026-12-01", to: "2026-12-31", ...reportExtras(v),
  totals: { total: 10, realizada: 7, faltou: 1, cancelada_profissional: 1, cancelada_paciente: 1, a_vir: 2, sem_desfecho: 0, em_consulta: 0, realizada_sem_servico: 0, no_show_rate: 12.5, cancel_rate: 20, earned_cents: v ? 145000 : null, forecast_cents: v ? 55000 : null },
  by_unit: [{ id: "u1", name: "Consultório", total: 10, consultas: 7, a_vir: 0, realizada: 7, faltou: 1, cancelada_profissional: 1, cancelada_paciente: 1, earned_cents: v ? 145000 : null, forecast_cents: v ? 55000 : null }],
  by_service: [{ id: "s1", name: "Clínica Médica", total: 10, consultas: 7, a_vir: 0, realizada: 7, faltou: 1, canceladas: 2, earned_cents: v ? 145000 : null }],
  by_day: Array.from({ length: 40 }, (_, i) => ({ day: `2026-12-${String(i % 28 + 1).padStart(2, "0")}`, total: 1, consultas: 1, a_vir: 0, realizada: 1, faltou: 0, canceladas: 0, earned_cents: v ? 70000 : null })),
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
    rows: Array.from({ length: n }, (_, i) => ({ ...rowExtras, id: `a${i}`, starts_at: "2026-12-11T13:30:00Z", patient_name: i === 0 ? "Maria (pedido pela página)" : `Paciente ${i}`, unit_name: "Consultório", service_name: "Clínica Médica", situation: "agendada" as const, value_cents: v ? 70000 : null })),
  });
  const pages = (b: Buffer) => (b.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;
  it("lista de consultas: colunas do CSV, nome do solicitante e valor só com permissão", () => {
    const withV = agendaListPdf(list(true));
    expect(withV.columns.map((c) => c.label)).toEqual(["Data", "Paciente", "Serviço e local", "Profissional", "Valor e pagamento", "Status e origem"]);
    expect(withV.rows[0].who).toBe("Maria (pedido pela página)");
    expect(withV.rows[0].when).toBe("11/12/2026\n10:30");
    expect(withV.rows[0].what).toBe("Clínica Médica\nConsultório");
    expect(withV.rows[0].value).toContain("700");
    expect(withV.rows[0].status).toBe("Sem desfecho\nPainel");
    const noV = agendaListPdf(list(false));
    expect(noV.columns.map((c) => c.label)).not.toContain("Valor e pagamento");
    expect(JSON.stringify(noV.rows)).not.toMatch(/R\$/);
  });
  it("a divisão em páginas não perde, repete nem troca a ordem das consultas", () => {
    const { columns, rows } = agendaListPdf(list(true, 189));
    const split = listPages(columns, rows);
    expect(split.flat()).toEqual(rows);
    expect(split.every((x) => x.length > 0)).toBe(true);
  });
  it("o PDF com a lista tem mais páginas e pagina uma lista longa", async () => {
    const base = await render(<AgendaReportPdf ctx={ctx} summary={summary(true)} unitName="x" professionalName="y" />);
    const curta = await render(<AgendaReportPdf ctx={ctx} summary={summary(true)} unitName="x" professionalName="y" list={list(true, 5)} />);
    const longa = await render(<AgendaReportPdf ctx={ctx} summary={summary(true)} unitName="x" professionalName="y" list={list(true, 300)} />);
    expect(curta.length).toBeGreaterThan(base.length);
    expect(pages(longa)).toBeGreaterThan(pages(curta) + 3);
    const enorme = await render(<AgendaReportPdf ctx={ctx} summary={summary(true)} unitName="x" professionalName="y" list={list(true, 601)} />);
    expect(pages(enorme)).toBe(pages(base));
  }, 60000);
});
