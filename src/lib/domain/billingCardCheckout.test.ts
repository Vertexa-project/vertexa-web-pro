import { describe, expect, it } from "vitest";

import type { ClinicBillingPayment } from "./billingHub";
import {
  cardCheckoutErrorView,
  createHostedCardCheckoutPayload,
  isExpectedCardCheckoutError,
  parseCardCheckoutReturn,
  resolveCardCheckoutSurface,
  safeHostedCheckoutUrl,
} from "./billingCardCheckout";

function payment(method: ClinicBillingPayment["method"], displayState: ClinicBillingPayment["displayState"]): ClinicBillingPayment {
  return {
    id: "p1",
    amountCents: 39000,
    currency: "BRL",
    dueDate: "2026-12-03",
    receivedDate: null,
    displayState,
    method,
  };
}

describe("billingCardCheckout", () => {
  it("payload só leva a ação e a clínica, sem preço nem dado de cartão", () => {
    expect(createHostedCardCheckoutPayload("c1")).toEqual({ action: "create_hosted_card_checkout", clinicId: "c1" });
  });

  it("aceita só link https do servidor", () => {
    expect(safeHostedCheckoutUrl("https://sandbox.asaas.com/checkoutSession/show?id=abc")).toContain("https://");
    expect(safeHostedCheckoutUrl("http://asaas.com/x")).toBeNull();
    expect(safeHostedCheckoutUrl("javascript:alert(1)")).toBeNull();
    expect(safeHostedCheckoutUrl(null)).toBeNull();
    expect(safeHostedCheckoutUrl("nao e url")).toBeNull();
  });

  it("lê o retorno do Asaas pela rota", () => {
    expect(parseCardCheckoutReturn("success")).toBe("success");
    expect(parseCardCheckoutReturn("cancel")).toBe("cancel");
    expect(parseCardCheckoutReturn("expired")).toBe("expired");
    expect(parseCardCheckoutReturn("x")).toBeNull();
    expect(parseCardCheckoutReturn(undefined)).toBeNull();
  });

  describe("estado da tela", () => {
    it("sem retorno nem pagamento de cartão mostra o botão", () => {
      expect(resolveCardCheckoutSurface({ returned: null, payments: [] })).toBe("cta");
      expect(resolveCardCheckoutSurface({ returned: null, payments: [payment("PIX", "received")] })).toBe("cta");
    });
    it("voltou com sucesso e o webhook ainda não confirmou = em confirmação", () => {
      expect(resolveCardCheckoutSurface({ returned: "success", payments: [] })).toBe("confirming");
      expect(resolveCardCheckoutSurface({ returned: "success", payments: [payment("PIX", "received")] })).toBe("confirming");
      expect(resolveCardCheckoutSurface({ returned: null, payments: [payment("CREDIT_CARD", "pending")] })).toBe("confirming");
    });
    it("cartão recebido = ativo, com ou sem retorno", () => {
      expect(resolveCardCheckoutSurface({ returned: "success", payments: [payment("CREDIT_CARD", "received")] })).toBe("active");
      expect(resolveCardCheckoutSurface({ returned: null, payments: [payment("CREDIT_CARD", "received")] })).toBe("active");
    });
    it("cancelou ou expirou", () => {
      expect(resolveCardCheckoutSurface({ returned: "cancel", payments: [] })).toBe("cancelled");
      expect(resolveCardCheckoutSurface({ returned: "expired", payments: [] })).toBe("expired");
    });
  });

  describe("erros em português, sem código técnico", () => {
    it.each([
      "identity_incomplete",
      "billing_phone_required",
      "billing_address_required",
      "billing_address_number_required",
      "billing_postal_code_required",
      "billing_province_required",
    ])("%s leva para completar o cadastro de cobrança", (code) => {
      const view = cardCheckoutErrorView(new Error(code));
      expect(view.needsBillingData).toBe(true);
      expect(view.message).not.toMatch(/billing_|_required|identity_/);
      expect(isExpectedCardCheckoutError(new Error(code))).toBe(true);
    });

    it("telefone, endereço, CEP e bairro têm mensagem própria", () => {
      expect(cardCheckoutErrorView(new Error("billing_phone_required")).message).toMatch(/telefone/i);
      expect(cardCheckoutErrorView(new Error("billing_address_required")).message).toMatch(/endereço/i);
      expect(cardCheckoutErrorView(new Error("billing_postal_code_required")).message).toMatch(/CEP/);
      expect(cardCheckoutErrorView(new Error("billing_province_required")).message).toMatch(/bairro/i);
    });

    it("liberação em produção, permissão e espera não pedem dado", () => {
      for (const code of ["production_locked", "forbidden", "outcome_unknown_requires_reconciliation", "checkout_paid_awaiting_reconciliation"]) {
        const view = cardCheckoutErrorView(new Error(code));
        expect(view.needsBillingData).toBe(false);
        expect(view.message).not.toMatch(/_/);
      }
    });

    it("erro desconhecido vira mensagem genérica", () => {
      const view = cardCheckoutErrorView(new Error("algo_estranho_502"));
      expect(view.message).toBe("Não foi possível abrir o pagamento por cartão agora. Tente novamente em instantes.");
      expect(isExpectedCardCheckoutError(new Error("algo_estranho_502"))).toBe(false);
    });
  });
});
