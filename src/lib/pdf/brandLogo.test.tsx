// Quadro #3428 C12: logo da clínica maior no cabeçalho, também no relatório da agenda; VERTEXA segue no rodapé.
import { reportExtras } from "@/lib/domain/agendaReports.fixtures";
import { isValidElement, type ReactNode } from "react";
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
  it("o relatório da agenda entrega a marca da clínica à casca", () => {
    const brand = { logoUri: "data:image/png;base64,AA", color: null };
    const totals = { total: 0, realizada: 0, faltou: 0, cancelada_profissional: 0, cancelada_paciente: 0, no_show_rate: null, cancel_rate: null, a_vir: 0, earned_cents: null, forecast_cents: null, sem_desfecho: 0, em_consulta: 0, realizada_sem_servico: 0 };
    const doc = AgendaReportPdf({ ctx: { brand, clinicName: "Clínica Teste", patientName: "", professionalName: null, emittedIso: "2026-12-23" }, summary: { from: "2026-12-01", to: "2026-12-23", totals, by_unit: [], by_service: [], by_day: [], can_values: false, ...reportExtras(false) }, unitName: "Todos", professionalName: "Todos" });
    const shell = (doc.props as { children: { type: unknown; props: { brand: unknown } } }).children;
    expect([shell.type, shell.props.brand]).toEqual([ReportShell, brand]);
  });
});
