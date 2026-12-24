import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({ supabase: { rpc } }));
import { PublicAppointmentPage } from "./PublicAppointmentPage";

const base = { available: true, clinic_name: "Clínica QA", starts_at: "2027-01-12T13:00:00Z", timezone: "America/Sao_Paulo", state: "aberta", professional_name: "Dra. Teste", unit_name: "Sala 1", unit_address: "Rua A, 10",
  video_url: null, confirmed: false, can_confirm: true, can_reschedule: true, can_request: false, requested: false, max_window_days: 60, payment: null };
let info: Record<string, unknown>;
let fail: string | null;
const calls = (fn: string) => rpc.mock.calls.filter((c) => c[0] === fn);
const open = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={["/consulta/tok"]}><Routes><Route path="/consulta/:token" element={<PublicAppointmentPage />} /></Routes></MemoryRouter></QueryClientProvider>);
beforeEach(() => {
  info = { ...base }; fail = null; rpc.mockReset();
  rpc.mockImplementation(async (fn: string, args: Record<string, string>) => {
    if (fn === "pc_get") return { data: info, error: null };
    if (fn === "pc_slots") return { data: [{ starts_at: "2027-01-13T12:00:00Z", ends_at: "2027-01-13T12:30:00Z", unit_id: "u" }], error: null };
    if (fail) return { data: null, error: { message: fail } };
    if (fn === "pc_confirm") info = { ...info, confirmed: true, can_confirm: false };
    if (fn === "pc_reschedule") { info = { ...info, starts_at: args.p_starts_at }; return { data: { starts_at: args.p_starts_at, confirmed: false }, error: null }; }
    if (fn === "pc_request_reschedule") info = { ...info, requested: true };
    return { data: null, error: null };
  });
});

describe("Consulta pelo link da mensagem (C18)", () => {
  it("confirma a presença sem login", async () => {
    open();
    expect(await screen.findByText(/12 de janeiro, às 10:00/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar presença" }));
    expect(await screen.findByText("Você já confirmou presença.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirmar presença" })).toBeNull();
  });
  it("remarca para um horário livre e mostra o novo", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Remarcar" }));
    fireEvent.click(await screen.findByRole("button", { name: /13 de janeiro/ }));
    fireEvent.click(screen.getByRole("button", { name: "09:00" }));
    fireEvent.click(screen.getByRole("button", { name: /Remarcar para/ }));
    expect(await screen.findByText(/A clínica vai confirmar o novo horário/)).toBeInTheDocument();
    expect(calls("pc_reschedule")[0][1]).toEqual({ p_token: "tok", p_starts_at: "2027-01-13T12:00:00Z" });
    expect(screen.getByText(/13 de janeiro, às 09:00/)).toBeInTheDocument(); // já com o novo horário quando o aviso aparece
  });
  it("horário ocupado no meio do caminho: avisa e busca os horários de novo", async () => {
    fail = "SLOT_UNAVAILABLE";
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Remarcar" }));
    fireEvent.click(await screen.findByRole("button", { name: /13 de janeiro/ }));
    fireEvent.click(screen.getByRole("button", { name: "09:00" }));
    fireEvent.click(screen.getByRole("button", { name: /Remarcar para/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("acabou de ser ocupado");
    await waitFor(() => expect(calls("pc_slots").length).toBeGreaterThan(1));
  });
  it("sem remarcação direta, vira pedido para a clínica", async () => {
    info = { ...base, can_reschedule: false, can_request: true };
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Pedir para remarcar" }));
    expect(await screen.findByText(/A clínica vai entrar em contato/)).toBeInTheDocument();
  });
  it("mostra o valor e a chave Pix da clínica", async () => {
    info = { ...base, payment: { amount_cents: 35000, pix_key: "pix@clinica.test", pix_holder: "Clínica QA" } };
    open();
    expect(await screen.findByText("pix@clinica.test")).toBeInTheDocument();
    expect(document.body).toHaveTextContent("R$ 350,00");
  });
  it("cancelada ou link inválido não oferece ação", async () => {
    info = { ...base, state: "cancelada", can_confirm: false, can_reschedule: false };
    const { unmount } = open();
    expect(await screen.findByText(/foi cancelada/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    unmount();
    info = { available: false };
    open();
    expect(await screen.findByText(/não vale mais/)).toBeInTheDocument();
  });
});
