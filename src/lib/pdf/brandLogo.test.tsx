// Quadro #3428 C12: logo da clínica maior no cabeçalho, também no relatório da agenda; VERTEXA segue no rodapé.
import { reportExtras, rowExtras } from "@/lib/domain/agendaReports.fixtures";
import { Children, isValidElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { AgendaReportPdf } from "./AgendaReportPdf";
import { Header, ReportShell } from "./primitives";

function images(node: ReactNode, out: Array<Record<string, unknown>> = []): Array<Record<string, unknown>> {
  if (Array.isArray(node)) node.forEach((n) => images(n, out));
  else if (isValidElement(node)) {
    const p = node.props as { src?: unknown; style?: Record<string, unknown>; children?: ReactNode };
    if (p.src) out.push({ src: p.src, ...p.style });
    images(p.children, out);
  }
  return out;
}

vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), useContext: () => ({ brandBg: "#000" }) }));

describe("logo da clínica no PDF", () => {
  it("altura 30, sem largura fixa (logo deitada não encolhe)", () => {
    const [logo] = images(Header({ clinicName: "Clínica Teste", code: "VTX", typeLabel: "Agenda", dateLabel: "23/12/2026", logoUri: "data:image/png;base64,AA" }));
    expect(logo).toMatchObject({ src: "data:image/png;base64,AA", height: 30, maxWidth: 96, objectFit: "contain" });
    expect(logo.width).toBeUndefined();
  });
  it("o relatório da agenda entrega a marca da clínica à casca, também nas páginas da lista", () => {
    const brand = { logoUri: "data:image/png;base64,AA", color: null };
    const totals = { total: 0, realizada: 0, faltou: 0, cancelada_profissional: 0, cancelada_paciente: 0, no_show_rate: null, cancel_rate: null, a_vir: 0, earned_cents: null, forecast_cents: null, sem_desfecho: 0, em_consulta: 0, realizada_sem_servico: 0 };
    const doc = AgendaReportPdf({ ctx: { brand, clinicName: "Clínica Teste", patientName: "", professionalName: null, emittedIso: "2026-12-23" }, summary: { from: "2026-12-01", to: "2026-12-23", totals, by_unit: [], by_service: [], by_day: [], can_values: false, ...reportExtras(false) }, unitName: "Todos", professionalName: "Todos", list: { can_values: false, truncated: false, rows: Array.from({ length: 40 }, (_, i) => ({ ...rowExtras, id: `a${i}`, starts_at: "2026-12-11T13:30:00Z", patient_name: `Paciente ${i}`, unit_name: "Consultório", service_name: "Consulta", situation: "agendada" as const, value_cents: null })) } });
    const shells = Children.toArray((doc.props as { children: ReactNode }).children) as Array<{ type: unknown; props: { brand: unknown } }>;
    expect(shells.length).toBeGreaterThan(2);
    for (const shell of shells) expect([shell.type, shell.props.brand]).toEqual([ReportShell, brand]);
  });
});
