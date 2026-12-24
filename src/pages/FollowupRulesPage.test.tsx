import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FollowupRulesPage } from "./FollowupRulesPage";
import { PublicNoticesPage } from "./PublicNoticesPage";

const rpc = vi.fn();
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { id: "pr", clinicId: "c1" } }) }));
vi.mock("@/components/Brand", () => ({ BrandMark: () => null }));

const config = { enabled: false, activated_at: null, can_switch: true, email_enabled: false, whatsapp_connected: false, consented: 0, patients: 3,
  steps: [{ key: "r0", label: "Dia do retorno", days: 0, audience: "patient", subject: "Dia", body: "Olá, {nome}!", enabled: true }] };

function show(path: string) {
  rpc.mockImplementation((fn: string) => Promise.resolve({
    data: fn === "followup_config_get" ? config : fn === "followup_public" ? { available: true, clinic_name: "Clínica Teste", stopped: false, question: { send_id: "s1" } } : null, error: null }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}><Routes><Route path="/regua" element={<FollowupRulesPage />} /><Route path="/avisos/:token" element={<PublicNoticesPage />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Régua automática", () => {
  beforeEach(() => rpc.mockReset());

  it("nasce desligada, explica os canais e só liga com confirmação", async () => {
    show("/regua");
    expect(await screen.findByRole("heading", { name: "Desligada" })).toBeInTheDocument();
    expect(screen.getByText(/Não disponível: falta contratar/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ligar a régua" }));
    expect(rpc).not.toHaveBeenCalledWith("followup_config_save", expect.anything());
    await userEvent.click(screen.getByRole("button", { name: "Confirmar: ligar o envio automático" }));
    expect(rpc).toHaveBeenCalledWith("followup_config_save", { p_clinic: "c1", p_enabled: true, p_steps: null });
  });

  it("dias apagados ou mensagem em branco não são salvos (D319)", async () => {
    show("/regua");
    const days = await screen.findByLabelText("Dias depois do retorno");
    await userEvent.clear(days);
    await userEvent.click(screen.getByRole("button", { name: "Salvar passos" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Dia do retorno: preencha os dias, de 0 a 365.");
    await userEvent.type(days, "0");
    await userEvent.clear(screen.getByLabelText("Mensagem"));
    await userEvent.click(screen.getByRole("button", { name: "Salvar passos" }));
    expect(screen.getByRole("alert")).toHaveTextContent("escreva o assunto e a mensagem");
    expect(rpc).not.toHaveBeenCalledWith("followup_config_save", expect.anything());
    await userEvent.type(screen.getByLabelText("Mensagem"), "Oi");
    await userEvent.click(screen.getByRole("button", { name: "Salvar passos" }));
    expect(rpc).toHaveBeenCalledWith("followup_config_save", expect.objectContaining({ p_steps: [expect.objectContaining({ days: 0, body: "Oi" })] }));
  });

  it("link do e-mail: responde com um toque e para com um toque, sem login", async () => {
    show("/avisos/abc");
    await userEvent.click(await screen.findByRole("button", { name: "Com dificuldade" }));
    expect(rpc).toHaveBeenCalledWith("followup_public_reply", { p_token: "abc", p_send: "s1", p_answer: "com_dificuldade" });
    expect(await screen.findByText(/A equipe vai falar com você/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Parar de receber" }));
    expect(rpc).toHaveBeenCalledWith("followup_public_stop", { p_token: "abc" });
  });
});
