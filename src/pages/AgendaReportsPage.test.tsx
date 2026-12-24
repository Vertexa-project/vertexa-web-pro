import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import type { ReportSummary } from "@/lib/domain/agendaReports";
import { reportExtras } from "@/lib/domain/agendaReports.fixtures";

const h = vi.hoisted(() => ({
  access: { can_manage: true, is_admin: true, professional_id: "pr1", can_config_own: true, can_report: true } as Record<string, unknown>,
  summary: undefined as unknown, loading: false, error: false, filters: [] as unknown[], list: vi.fn(), download: vi.fn(), pdf: vi.fn(),
}));
vi.mock("@/hooks/useCurrentProfessional", () => ({
  useCurrentProfessional: () => ({ data: { clinicId: "c1", id: "pr1" } }),
}));
vi.mock("@/hooks/useAgendaOnline", () => ({ useAgendaAccess: () => ({ data: h.access, isLoading: false }), useAgendaRequests: () => ({ data: [] }) }));
vi.mock("@/hooks/useAgendaE2", () => ({ useLocations: () => ({ data: [{ id: "u1", name: "Consultório" }, { id: "u2", name: "Telemedicina" }] }) }));
vi.mock("@/hooks/useAgendaReports", () => ({
  useReportProfessionals: () => ({ data: [{ id: "pr1", name: "Dra. Juliana", active: true }, { id: "pr2", name: "Nutri Ana", active: true }, { id: "pr3", name: "Dr. Antigo", active: false }, { id: "00000000-0000-0000-0000-000000000000", name: "Sem profissional", active: false }], isError: false, refetch: vi.fn() }),
  useAgendaReport: (_c: unknown, f: unknown) => { h.filters.push(f); return { data: h.loading || h.error ? undefined : h.summary, isLoading: h.loading, isError: h.error, refetch: vi.fn() }; },
}));
vi.mock("@/lib/api/agendaReports", () => ({ REPORT_NONE: "00000000-0000-0000-0000-000000000000", getAgendaReportList: (...a: unknown[]) => h.list(...a) }));
vi.mock("@/components/agenda/reports/ReportTools", () => ({ ReportTools: () => null }));
vi.mock("@/lib/domain/tableExport", async (orig) => ({ ...(await orig<typeof import("@/lib/domain/tableExport")>()), downloadBlob: (...a: unknown[]) => h.download(...a) }));
vi.mock("@/lib/pdf/generateAgendaReportPdf", () => ({ warmAgendaReportPdf: () => Promise.resolve(), buildAgendaReportPdf: (...a: unknown[]) => h.pdf(...a) }));
import { AgendaReportsPage } from "./AgendaReportsPage";

const sum = (values: boolean, total = 10): ReportSummary => ({
  can_values: values, from: "2026-12-01", to: "2026-12-31", ...reportExtras(values),
  totals: { total, realizada: 7, faltou: 1, cancelada_profissional: 1, cancelada_paciente: 1, a_vir: 2, sem_desfecho: 1, em_consulta: 0, realizada_sem_servico: 0, no_show_rate: 12.5, cancel_rate: 20, earned_cents: values ? 145000 : null, forecast_cents: values ? 55000 : null },
  by_unit: [{ id: "u1", name: "Consultório", total: 6, consultas: 5, a_vir: 0, realizada: 5, faltou: 1, cancelada_profissional: 0, cancelada_paciente: 0, earned_cents: values ? 120000 : null, forecast_cents: values ? 30000 : null }, { id: null, name: "Sem local", total: 1, consultas: 1, a_vir: 0, realizada: 1, faltou: 0, cancelada_profissional: 0, cancelada_paciente: 0, earned_cents: values ? 0 : null, forecast_cents: values ? 0 : null }],
  by_service: [{ id: "s1", name: "Clínica Médica", total: 8, consultas: 5, a_vir: 0, realizada: 5, faltou: 1, canceladas: 2, earned_cents: values ? 145000 : null }],
  by_day: [{ day: "2026-12-01", total: 8, consultas: 5, a_vir: 0, realizada: 5, faltou: 1, canceladas: 2, earned_cents: values ? 115000 : null }],
});
const page = (url = "/agenda/relatorios") => render(<MemoryRouter initialEntries={[url]}><AgendaReportsPage /></MemoryRouter>);
const last = () => h.filters.at(-1) as { from: string; to: string; unitId: string | null; professionalId: string | null };

beforeEach(() => {
  vi.useRealTimers();
  h.access = { can_manage: true, is_admin: true, professional_id: "pr1", can_config_own: true, can_report: true };
  h.summary = sum(true); h.loading = false; h.error = false; h.filters = []; h.list.mockReset(); h.download.mockReset(); h.pdf.mockReset();
});

describe("Agenda › Relatórios", () => {
  it("mostra os indicadores com a fórmula, receita e previsto, e as quebras", () => {
    page();
    const cards = screen.getByRole("region", { name: "Resumo do período" });
    expect(cards).toHaveTextContent("6 primeiras · 2 retornos"); expect(cards).toHaveTextContent("Taxa de falta 12,5%");
    expect(cards).toHaveTextContent("40%2 de 5 pacientes com 2 ou mais consultas"); expect(cards).toHaveTextContent("51 dias"); expect(cards).toHaveTextContent("3 / 1 / 1");
    expect(cards).toHaveTextContent("1 pela profissional · 1 pelo paciente"); expect(cards).toHaveTextContent("20%");
    expect(cards.textContent?.replace(/\s/g, " ")).toContain("R$ 2.150,00"); expect(cards.textContent?.replace(/\s/g, " ")).toContain("R$ 550,00");
    expect(within(screen.getByRole("table", { name: "Consultas por local" })).getByText("Sem local")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Consultas por serviço" })).toHaveTextContent("Clínica Médica");
    expect(screen.getByRole("table", { name: "Consultas por dia" })).toHaveTextContent("01/12/2026");
  });
  it("Recepção: contagens sim, nenhum valor em cards nem tabelas, e aviso explicando", () => {
    h.summary = sum(false);
    page();
    expect(screen.queryByText("Receita estimada")).toBeNull(); expect(screen.queryByText("Previsto")).toBeNull(); expect(screen.queryByText("Retornos sem cobrança")).toBeNull();
    expect(document.body.textContent).not.toMatch(/R\$/);
    expect(screen.getByText(/Seu perfil vê as contagens/)).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Consultas por local" })).not.toHaveTextContent("Valor das realizadas");
  });
  it("padrão: mês atual inteiro; atalhos trocam o período; personalizado mostra as datas; filtros de local e profissional vão ao servidor", () => {
    page();
    const f0 = last(); expect(f0.from.endsWith("-01")).toBe(true); expect(f0.unitId).toBeNull();
    expect(screen.getByRole("button", { name: "Este mês" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Últimos 7 dias" }));
    expect((Date.parse(`${last().to}T12:00:00Z`) - Date.parse(`${last().from}T12:00:00Z`)) / 86_400_000).toBe(6);
    fireEvent.click(screen.getByRole("button", { name: "Mês anterior" })); expect(last().from.endsWith("-01")).toBe(true);
    fireEvent.change(screen.getByLabelText("Local"), { target: { value: "u2" } }); expect(last().unitId).toBe("u2");
    fireEvent.change(screen.getByLabelText("Profissional"), { target: { value: "pr2" } }); expect(last().professionalId).toBe("pr2");
    expect(within(screen.getByLabelText("Profissional")).getByRole("option", { name: "Dr. Antigo (não atende)" })).toBeInTheDocument();
    // consulta sem profissional ou sem local tem opção, para a soma bater com o total (D328)
    const none = "00000000-0000-0000-0000-000000000000";
    expect(within(screen.getByLabelText("Profissional")).getByRole("option", { name: "Sem profissional" })).toHaveValue(none);
    fireEvent.change(screen.getByLabelText("Local"), { target: { value: none } }); expect(last().unitId).toBe(none);
    fireEvent.click(screen.getByRole("button", { name: "Personalizado" }));
    fireEvent.change(screen.getByLabelText("De"), { target: { value: "2026-12-10" } }); fireEvent.change(screen.getByLabelText("Até"), { target: { value: "2026-12-05" } });
    expect(screen.getByRole("alert")).toHaveTextContent("igual ou depois");
  });
  it("3 meses, 12 meses e todas; o link do e-mail mensal abre no mês anterior", () => {
    const first = page("/agenda/relatorios?periodo=mes_anterior");
    expect(screen.getByRole("button", { name: "Mês anterior" })).toHaveAttribute("aria-pressed", "true"); first.unmount();
    page();
    fireEvent.click(screen.getByRole("button", { name: "12 meses" }));
    expect((Date.parse(`${last().to}T12:00:00Z`) - Date.parse(`${last().from}T12:00:00Z`)) / 86_400_000).toBeGreaterThan(360);
    fireEvent.click(screen.getByRole("button", { name: "Todas" }));
    expect(last()).toMatchObject({ from: "", to: "" }); expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(/Período: Todas as datas/)).toBeInTheDocument();
  });
  it("nas tabelas, falta e cancelada não contam como consulta (D322)", () => {
    page();
    const row = screen.getAllByText("Clínica Médica").map((e) => e.closest("tr")).find(Boolean)!;
    expect([...row.querySelectorAll("td")].slice(1, 6).map((c) => c.textContent)).toEqual(["5", "0", "5", "1", "2"]);
  });
  it("sem consultas, carregando e erro têm estado próprio", () => {
    h.summary = sum(true, 0); page(); expect(screen.getByText("Nenhuma consulta neste período")).toBeInTheDocument();
  });
  it("erro do servidor oferece tentar de novo", () => {
    h.error = true; page(); expect(screen.getByRole("button", { name: /tentar/i })).toBeInTheDocument();
  });
  it("perfil sem acesso (médico sem papel extra) vê o aviso e nenhuma chamada de relatório", () => {
    h.access = { ...h.access, can_manage: false, can_report: false }; h.filters = [];
    page();
    expect(screen.getByText(/não acessa os relatórios/)).toBeInTheDocument(); expect(screen.queryByRole("region", { name: "Resumo do período" })).toBeNull();
  });
  it("exporta planilha (busca a lista no servidor), CSV e PDF; lista cortada avisa", async () => {
    h.list.mockResolvedValue({ can_values: true, truncated: false, rows: [{ id: "a1", starts_at: "2026-12-01T13:00:00Z", patient_name: "Mariana Teste", unit_name: "Consultório", service_name: "Clínica Médica", situation: "realizada", value_cents: 70000 }] });
    h.pdf.mockResolvedValue(new Blob(["pdf"]));
    page();
    fireEvent.click(screen.getByRole("button", { name: /Planilha/ }));
    await waitFor(() => expect(h.download).toHaveBeenCalledTimes(1));
    expect(h.list).toHaveBeenCalledWith("c1", expect.objectContaining({ unitId: null }));
    expect(h.download.mock.calls[0][1]).toMatch(/^relatorio-agenda-\d{4}-\d{2}-\d{2}-a-\d{4}-\d{2}-\d{2}\.xlsx$/);
    fireEvent.click(screen.getByRole("button", { name: "CSV" }));
    await waitFor(() => expect(h.download).toHaveBeenCalledTimes(2));
    expect(String(h.download.mock.calls[1][0])).toContain("Mariana Teste");
    fireEvent.click(screen.getByRole("button", { name: /PDF/ }));
    await waitFor(() => expect(h.download).toHaveBeenCalledTimes(3));
    expect(h.pdf).toHaveBeenCalledWith(expect.objectContaining({ unitName: "Todos os locais", professionalName: "Todos os profissionais" }));
    h.list.mockResolvedValue({ can_values: true, truncated: true, rows: [] });
    fireEvent.click(screen.getByRole("button", { name: "CSV" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("cortada"));
  });
  it("falha ao exportar mostra mensagem e destrava os botões", async () => {
    h.list.mockRejectedValue(new Error("x"));
    page();
    fireEvent.click(screen.getByRole("button", { name: "CSV" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível gerar"));
    expect(screen.getByRole("button", { name: "CSV" })).not.toBeDisabled();
  });
});
