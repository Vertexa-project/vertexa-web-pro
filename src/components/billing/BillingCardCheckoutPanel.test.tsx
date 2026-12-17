import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import type { ClinicBillingPayment } from "@/lib/domain/billingHub";

const state = vi.hoisted(() => ({
  payments: [] as ClinicBillingPayment[] | undefined,
  loading: false,
  refetch: vi.fn(),
  mutateAsync: vi.fn(),
  isPending: false,
}));

vi.mock("@/hooks/useBillingHub", () => ({
  useClinicBillingPayments: () => ({ data: state.payments, isLoading: state.loading, refetch: state.refetch }),
}));
vi.mock("@/hooks/useBillingCardCheckout", () => ({
  useCreateHostedCardCheckout: () => ({ mutateAsync: state.mutateAsync, isPending: state.isPending }),
}));
vi.mock("@/lib/observability/sentry", () => ({ captureException: vi.fn() }));

const { BillingCardCheckoutPanel } = await import("./BillingCardCheckoutPanel");

function card(displayState: ClinicBillingPayment["displayState"]): ClinicBillingPayment {
  return { id: "p1", amountCents: 39000, currency: "BRL", dueDate: "2026-12-03", receivedDate: null, displayState, method: "CREDIT_CARD" };
}

function renderPanel(props: { returned?: "success" | "cancel" | "expired" | null } = {}) {
  const navigate = vi.fn<(url: string) => void>();
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <BillingCardCheckoutPanel clinicId="c1" returned={props.returned ?? null} navigate={navigate} />
    </QueryClientProvider>,
  );
  return { navigate, client };
}

describe("BillingCardCheckoutPanel (Quadro #1568)", () => {
  beforeEach(() => {
    state.payments = [];
    state.refetch.mockReset();
    state.mutateAsync.mockReset();
    state.isPending = false;
    state.loading = false;
  });

  it("não mostra Assinar com cartão enquanto os pagamentos carregam (D237: piscava numa assinatura já paga)", () => {
    state.payments = undefined;
    state.loading = true;
    renderPanel();
    expect(screen.getByTestId("billing-card-loading")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Assinar com cartão" })).not.toBeInTheDocument();
  });

  it("mostra o botão Assinar com cartão e abre o link do Asaas devolvido pelo servidor", async () => {
    state.mutateAsync.mockResolvedValue({ hostedUrl: "https://sandbox.asaas.com/checkoutSession/show?id=abc" });
    const { navigate } = renderPanel();
    expect(screen.getByText(/não vê nem guarda o número do cartão/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Assinar com cartão" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("https://sandbox.asaas.com/checkoutSession/show?id=abc"));
    expect(state.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it("não tem campo de cartão na tela", () => {
    renderPanel();
    expect(screen.queryByLabelText(/número do cartão|cvv|validade/i)).toBeNull();
    expect(document.querySelectorAll("input").length).toBe(0);
  });

  it("dado de cobrança faltando mostra mensagem clara e leva ao cadastro", async () => {
    state.mutateAsync.mockRejectedValue(new Error("billing_postal_code_required"));
    const section = document.createElement("div");
    section.id = "dados-cobranca";
    section.scrollIntoView = vi.fn();
    const input = document.createElement("input");
    section.appendChild(input);
    document.body.appendChild(section);
    const { navigate } = renderPanel();
    await userEvent.click(screen.getByRole("button", { name: "Assinar com cartão" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Falta o CEP de cobrança");
    expect(screen.getByRole("alert").textContent).not.toMatch(/billing_|_required/);
    expect(navigate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Completar dados de cobrança" }));
    expect(section.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    section.remove();
  });

  it("liberação de produção pendente aparece em português e sem botão de cadastro", async () => {
    state.mutateAsync.mockRejectedValue(new Error("production_locked"));
    renderPanel();
    await userEvent.click(screen.getByRole("button", { name: "Assinar com cartão" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ainda não está liberado");
    expect(screen.queryByRole("button", { name: "Completar dados de cobrança" })).toBeNull();
    expect(screen.getByRole("button", { name: "Assinar com cartão" })).toBeEnabled();
  });

  it("checkout já aberto: clicar de novo pede de novo e reabre o mesmo link", async () => {
    state.mutateAsync.mockResolvedValue({ hostedUrl: "https://sandbox.asaas.com/checkoutSession/show?id=igual" });
    const { navigate } = renderPanel();
    await userEvent.click(screen.getByRole("button", { name: "Assinar com cartão" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole("button", { name: "Assinar com cartão" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(2));
    expect(navigate.mock.calls[0][0]).toBe(navigate.mock.calls[1][0]);
  });

  it("volta do Asaas com sucesso: Pagamento em confirmação e relê o estado", async () => {
    vi.useFakeTimers();
    try {
      renderPanel({ returned: "success" });
      expect(screen.getByText("Pagamento em confirmação")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Assinar com cartão" })).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6100);
      });
      expect(state.refetch).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("webhook confirmou (cartão recebido): estado ativo", () => {
    state.payments = [card("received")];
    renderPanel({ returned: "success" });
    expect(screen.getByText("Assinatura por cartão ativa")).toBeInTheDocument();
    expect(screen.queryByText("Pagamento em confirmação")).toBeNull();
  });

  it("cancelou no Asaas: avisa que nada foi cobrado e deixa tentar de novo", () => {
    renderPanel({ returned: "cancel" });
    expect(screen.getByText(/Nada foi cobrado/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Assinar com cartão" })).toBeEnabled();
  });

  it("link expirado: avisa e deixa gerar de novo", () => {
    renderPanel({ returned: "expired" });
    expect(screen.getByText(/link de pagamento expirou/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Assinar com cartão" })).toBeEnabled();
  });

  it("enquanto abre, o botão fica desabilitado (sem clique duplo)", async () => {
    let resolve: (v: { hostedUrl: string }) => void = () => undefined;
    state.mutateAsync.mockReturnValue(new Promise((r) => { resolve = r; }));
    renderPanel();
    await userEvent.click(screen.getByRole("button", { name: "Assinar com cartão" }));
    expect(screen.getByRole("button", { name: /Abrindo o pagamento/ })).toBeDisabled();
    resolve({ hostedUrl: "https://sandbox.asaas.com/x" });
  });
});
