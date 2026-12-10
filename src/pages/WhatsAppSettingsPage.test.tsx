import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({
  admin: true, adminLoading: false,
  access: { can_attend: true, entitled: true, is_admin: true, connected: false, status: "configured" } as Record<string, unknown>,
  setup: {
    verify_token: "tok_verify_0123456789abcdef0123456789abcdef", phone_number_id: "257700000000001", waba_id: "257700000009999", display_phone: null, verified_name: null, quality: null,
    status: "configured", last_error: null, last_checked_at: null, app_secret_last4: "wxyz", token_last4: "9XYZ", connected_at: null,
  } as Record<string, unknown>,
  save: vi.fn(async (_v: Record<string, string>) => ({})), check: vi.fn(async () => ({ connected: true, display_phone: "+55 41 3000-0000", verified_name: "Clínica A" })), disconnect: vi.fn(async () => ({})),
}));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { clinicId: "c1" }, isLoading: false }) }));
vi.mock("@/hooks/useIsClinicAdmin", () => ({ useIsClinicAdmin: () => ({ isClinicAdmin: h.admin, isLoading: h.adminLoading }) }));
vi.mock("@/hooks/useWhatsapp", () => ({
  useWaAccess: () => ({ data: h.access, isLoading: false, isError: false, refetch: vi.fn() }),
  useWaSetup: () => ({ data: h.setup, isLoading: false, isError: false, refetch: vi.fn() }),
  useSaveWaConnection: () => ({ mutateAsync: h.save, isPending: false }),
  useCheckWa: () => ({ mutateAsync: h.check, isPending: false }),
  useDisconnectWa: () => ({ mutateAsync: h.disconnect, isPending: false }),
}));

import { WhatsAppSettingsPage } from "./WhatsAppSettingsPage";

const page = () => render(<MemoryRouter><WhatsAppSettingsPage /></MemoryRouter>);

beforeEach(() => {
  h.admin = true;
  h.access = { can_attend: true, entitled: true, is_admin: true, connected: false, status: "configured" };
  h.setup = { ...h.setup, status: "configured", last_error: null, app_secret_last4: "wxyz", token_last4: "9XYZ", phone_number_id: "257700000000001", waba_id: "257700000009999" };
  [h.save, h.check, h.disconnect].forEach((m) => m.mockClear());
});

describe("Configurações › WhatsApp", () => {
  it("só o admin da clínica configura", () => {
    h.admin = false;
    page();
    expect(screen.getByText("Só o administrador da clínica configura o WhatsApp")).toBeInTheDocument();
    expect(screen.queryByLabelText(/App Secret/)).toBeNull();
  });
  it("fora do plano máximo: aviso de upgrade e nenhum campo", () => {
    h.access = { can_attend: true, entitled: false, is_admin: true, connected: false, status: "disconnected" };
    page();
    expect(screen.getByTestId("wa-upgrade")).toBeInTheDocument();
    expect(screen.queryByLabelText(/App Secret/)).toBeNull();
  });
  it("tutorial passo a passo com os 8 passos e os termos da Meta", () => {
    page();
    const steps = within(screen.getByTestId("wa-tutorial")).getAllByRole("listitem");
    expect(steps.length).toBe(8);
    const text = screen.getByTestId("wa-tutorial").textContent ?? "";
    for (const t of ["Empresa", "App Secret", "token permanente", "Phone Number ID", "WABA", "Verify Token", "messages"]) expect(text).toContain(t);
  });
  it("mostra só os 4 últimos dos segredos e nunca o valor inteiro", () => {
    page();
    expect(screen.getByLabelText(/App Secret/)).toHaveAttribute("placeholder", "••••••••wxyz");
    expect(screen.getByLabelText(/App Secret/)).toHaveAttribute("type", "password");
    expect(screen.getByLabelText(/Token permanente/)).toHaveAttribute("placeholder", "••••••••9XYZ");
    expect(screen.getByLabelText(/Token permanente/)).toHaveValue("");
    expect(screen.getByLabelText("Phone Number ID")).toHaveValue("257700000000001");
    expect(screen.getByLabelText(/WABA ID/)).toHaveValue("257700000009999");
  });
  it("mostra a URL do webhook e o Verify Token gerado para colar na Meta", () => {
    page();
    expect((screen.getByLabelText("URL de retorno") as HTMLInputElement).value).toMatch(/\/functions\/v1\/whatsapp-webhook$/);
    expect(screen.getByLabelText("Verify Token")).toHaveValue("tok_verify_0123456789abcdef0123456789abcdef");
    expect(screen.getByRole("button", { name: "Copiar Verify Token" })).toBeInTheDocument();
  });
  it("Salvar manda os 4 campos; segredo em branco mantém o que já está salvo; limpa os campos de segredo", async () => {
    page();
    fireEvent.change(screen.getByLabelText(/App Secret/), { target: { value: "NovoSegredo1234567890abcd" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ phoneNumberId: "257700000000001", wabaId: "257700000009999", appSecret: "NovoSegredo1234567890abcd", accessToken: "" }));
    await waitFor(() => expect(screen.getByLabelText(/App Secret/)).toHaveValue(""));
    expect(await screen.findByText("Salvo. Agora clique em Conferir na Meta.")).toBeInTheDocument();
  });
  it("sem nada salvo, Salvar exige os 4 campos", () => {
    h.setup = { ...h.setup, status: "disconnected", app_secret_last4: null, token_last4: null, phone_number_id: null, waba_id: null };
    page();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Conferir na Meta/ })).toBeDisabled();
    expect(screen.getByTestId("wa-status")).toHaveTextContent("Não conectado");
  });
  it("Conferir na Meta mostra o resultado; erro da Meta aparece em texto simples", async () => {
    page();
    fireEvent.click(screen.getByRole("button", { name: /Conferir na Meta/ }));
    expect(await screen.findByText(/Conectado: \+55 41 3000-0000 \(Clínica A\)/)).toBeInTheDocument();
    h.check.mockResolvedValueOnce({ connected: false, error: "O token da Meta venceu ou está errado." } as never);
    fireEvent.click(screen.getByRole("button", { name: /Conferir na Meta/ }));
    expect(await screen.findByText("O token da Meta venceu ou está errado.")).toBeInTheDocument();
  });
  it("Desconectar pede confirmação e só então desconecta", async () => {
    page();
    fireEvent.click(screen.getByRole("button", { name: /Desconectar/ }));
    expect(h.disconnect).not.toHaveBeenCalled();
    expect(screen.getByText("Desconectar o WhatsApp?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Desconectar", hidden: false }));
    await waitFor(() => expect(h.disconnect).toHaveBeenCalledTimes(1));
  });
  it("mostra o número e o nome verificado quando conectado", () => {
    h.setup = { ...h.setup, status: "connected", display_phone: "+55 41 3000-0000", verified_name: "Clínica A", quality: "GREEN" };
    page();
    expect(screen.getByTestId("wa-status")).toHaveTextContent("Conectado");
    expect(screen.getByTestId("wa-status")).toHaveTextContent("Clínica A");
  });
});
