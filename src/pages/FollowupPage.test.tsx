import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { followupErrorText } from "@/lib/domain/followup";
import { FollowupPage } from "./FollowupPage";

const rpc = vi.fn();
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { id: "pr", clinicId: "c1" } }) }));
vi.mock("@/pages/RetentionPage", () => ({ RetentionOverview: () => <p>painel de adesão</p> }));

const row = { patient_id: "p1", name: "Paciente Um", situation: "retorno_vencido", last_visit_on: "2026-10-01", return_on: "2026-12-23", next_appt_at: null,
  exam_total: 0, exam_received: 0, paused: false, paused_reason: null, channel: "sem_canal", consent: null, imported_no_login: false, next_step: null, next_on: null, sent_count: 0, last_sent_at: null };
const list = (clinical: boolean) => ({ today: "2026-12-24", clinical, can_configure: clinical, rules_on: false, total: 1, counts: { retorno_vencido: 1 }, items: [row] });

function show(clinical = true) {
  rpc.mockImplementation((fn: string) => Promise.resolve({
    data: fn === "followup_list" ? list(clinical) : fn === "followup_detail" ? { clinical, history: [], patient: { ...row, full_name: row.name, closed: false } } : null, error: null }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><FollowupPage /></MemoryRouter></QueryClientProvider>);
}

describe("Acompanhamento", () => {
  beforeEach(() => rpc.mockReset());

  it("mostra a situação calculada, o canal que falta e filtra no servidor", async () => {
    show();
    expect(await screen.findByText("Paciente Um")).toBeInTheDocument();
    expect(screen.getByText("Sem canal", { selector: "td,dd" })).toBeInTheDocument();
    expect(screen.getByText("Régua desligada")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Retorno vencido/ }));
    expect(rpc).toHaveBeenLastCalledWith("followup_list", expect.objectContaining({ p_filters: { situation: "retorno_vencido" }, p_offset: 0 }));
  });

  it("abre o detalhe com o atalho para agendar e pausa pelo servidor", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Ver Paciente Um" }));
    expect(await screen.findByRole("link", { name: "Agendar retorno" })).toHaveAttribute("href", "/agenda?agendar=p1");
    await userEvent.click(screen.getByRole("button", { name: "Pausar régua" }));
    expect(rpc).toHaveBeenCalledWith("followup_action", { p_patient: "p1", p_action: "pause" });
  });

  it("a aba de adesão só aparece para quem tem acesso clínico", async () => {
    show(false);
    await screen.findByText("Paciente Um");
    expect(screen.queryByRole("tab", { name: "Adesão" })).not.toBeInTheDocument();
  });

  it("traduz o erro do servidor", () => {
    expect(followupErrorText({ message: "WEEKLY_LIMIT" })).toMatch(/2 mensagens/);
    expect(followupErrorText({ message: "PATIENT_OPTED_OUT" })).toMatch(/Só ele/);
  });
});
