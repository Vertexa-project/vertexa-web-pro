// Cartão de crédito recorrente por checkout hospedado do Asaas (Quadro #1568). Sem I/O.
// O número do cartão nunca passa pela Vertexa: a pessoa paga na página do Asaas e volta para a tela.

import type { ClinicBillingPayment } from "./billingHub";

export const CREATE_HOSTED_CARD_CHECKOUT_ACTION = "create_hosted_card_checkout" as const;

export type CardCheckoutReturn = "success" | "cancel" | "expired";

export function parseCardCheckoutReturn(value: string | null | undefined): CardCheckoutReturn | null {
  return value === "success" || value === "cancel" || value === "expired" ? value : null;
}

export function createHostedCardCheckoutPayload(clinicId: string): {
  action: typeof CREATE_HOSTED_CARD_CHECKOUT_ACTION;
  clinicId: string;
} {
  return { action: CREATE_HOSTED_CARD_CHECKOUT_ACTION, clinicId };
}

/** Só abre o endereço devolvido pelo servidor se for https. Nunca monta o link no navegador. */
export function safeHostedCheckoutUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export type CardCheckoutSurface = "cta" | "confirming" | "active" | "cancelled" | "expired";

/**
 * O estado vem do que o servidor já mostra (pagamentos da clínica); não existe estado novo.
 * Pagamento de cartão recebido = ativo. Voltou do Asaas com sucesso (ou há cartão pendente) =
 * em confirmação até o webhook confirmar.
 */
export function resolveCardCheckoutSurface(input: {
  returned: CardCheckoutReturn | null;
  payments: readonly ClinicBillingPayment[];
}): CardCheckoutSurface {
  const card = input.payments.filter((item) => item.method === "CREDIT_CARD");
  if (card.some((item) => item.displayState === "received")) return "active";
  if (input.returned === "success" || card.some((item) => item.displayState === "pending")) return "confirming";
  if (input.returned === "cancel") return "cancelled";
  if (input.returned === "expired") return "expired";
  return "cta";
}

export interface CardCheckoutErrorView {
  message: string;
  /** Falta dado de cobrança: leva para completar o cadastro. */
  needsBillingData: boolean;
}

const MISSING_DATA: Record<string, string> = {
  identity_incomplete: "Complete o nome, o CPF/CNPJ e o e-mail de cobrança para assinar com cartão.",
  identity_context_unavailable: "Complete os dados de cobrança da clínica para assinar com cartão.",
  billing_phone_required: "Falta o telefone de cobrança. Preencha para assinar com cartão.",
  billing_address_required: "Falta o endereço de cobrança. Preencha para assinar com cartão.",
  billing_address_number_required: "Falta o número do endereço de cobrança. Preencha para assinar com cartão.",
  billing_postal_code_required: "Falta o CEP de cobrança. Preencha para assinar com cartão.",
  billing_province_required: "Falta o bairro de cobrança. Preencha para assinar com cartão.",
};

const OTHER_ERRORS: Record<string, string> = {
  forbidden: "Apenas o administrador da clínica pode assinar o plano.",
  unauthorized: "Sua sessão expirou. Entre novamente para continuar.",
  production_locked: "O pagamento por cartão ainda não está liberado para esta clínica.",
  production_fixture_forbidden: "O pagamento por cartão ainda não está liberado para esta clínica.",
  outcome_unknown_requires_reconciliation:
    "O Asaas demorou para responder e a página de pagamento ainda não foi criada. Aguarde alguns minutos e tente de novo. Não haverá cobrança em dobro.",
  checkout_paid_awaiting_reconciliation: "O pagamento já foi feito e está em confirmação. Aguarde alguns instantes.",
  checkout_customer_unbound_requires_reconciliation:
    "Há um pagamento anterior em confirmação. Aguarde alguns minutos antes de tentar de novo.",
  provider_rejected: "O Asaas não aceitou criar a página de pagamento. Confira os dados de cobrança e tente de novo.",
  attempt_expired: "O link de pagamento expirou. Clique em Assinar com cartão para gerar outro.",
};

export function cardCheckoutErrorView(error: unknown): CardCheckoutErrorView {
  const code = error instanceof Error ? error.message : "";
  if (code in MISSING_DATA) return { message: MISSING_DATA[code], needsBillingData: true };
  if (code in OTHER_ERRORS) return { message: OTHER_ERRORS[code], needsBillingData: false };
  return {
    message: "Não foi possível abrir o pagamento por cartão agora. Tente novamente em instantes.",
    needsBillingData: false,
  };
}

export function isExpectedCardCheckoutError(error: unknown): boolean {
  const code = error instanceof Error ? error.message : "";
  return code in MISSING_DATA || code in OTHER_ERRORS;
}

export const CARD_CHECKOUT_COPY = {
  title: "Cartão de crédito",
  intro:
    "Assinatura mensal no cartão, renovada automaticamente. Você paga na página segura do Asaas; a Vertexa não vê nem guarda o número do cartão.",
  button: "Assinar com cartão",
  opening: "Abrindo o pagamento…",
  confirming: "Pagamento em confirmação",
  confirmingBody: "Recebemos o retorno do Asaas. Estamos aguardando a confirmação do cartão; esta tela atualiza sozinha.",
  active: "Assinatura por cartão ativa",
  activeBody: "O pagamento no cartão foi confirmado e a cobrança mensal segue automática.",
  cancelled: "Você saiu do pagamento sem concluir. Nada foi cobrado.",
  expired: "O link de pagamento expirou. Nada foi cobrado.",
  completeData: "Completar dados de cobrança",
} as const;
