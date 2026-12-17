import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CreditCard, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useCreateHostedCardCheckout } from "@/hooks/useBillingCardCheckout";
import { useClinicBillingPayments } from "@/hooks/useBillingHub";
import {
  CARD_CHECKOUT_COPY,
  cardCheckoutErrorView,
  isExpectedCardCheckoutError,
  resolveCardCheckoutSurface,
  type CardCheckoutErrorView,
  type CardCheckoutReturn,
} from "@/lib/domain/billingCardCheckout";
import { captureException } from "@/lib/observability/sentry";
import { qk } from "@/lib/queryKeys";

export const BILLING_DATA_SECTION_ID = "dados-cobranca";
const CONFIRMING_POLL_MS = 6000;

function openBillingDataSection() {
  const section = document.getElementById(BILLING_DATA_SECTION_ID);
  if (!section) return;
  section.scrollIntoView({ behavior: "smooth", block: "start" });
  section.querySelector<HTMLElement>("input:not([disabled]), button")?.focus({ preventScroll: true });
}

function goToHostedCheckout(url: string) {
  window.location.assign(url);
}

export function BillingCardCheckoutPanel({
  clinicId,
  returned,
  navigate = goToHostedCheckout,
}: {
  clinicId: string;
  returned: CardCheckoutReturn | null;
  navigate?: (url: string) => void;
}) {
  const qc = useQueryClient();
  const payments = useClinicBillingPayments(clinicId, true);
  const create = useCreateHostedCardCheckout(clinicId);
  const [error, setError] = useState<CardCheckoutErrorView | null>(null);
  const [opening, setOpening] = useState(false);

  // Enquanto os pagamentos não chegam, não mostra "Assinar com cartão": numa assinatura já paga ele piscava antes de virar "ativa" (D237).
  const loadingPayments = payments.data === undefined && payments.isLoading;
  const surface = loadingPayments ? "loading" : resolveCardCheckoutSurface({ returned, payments: payments.data ?? [] });
  const refetchPayments = payments.refetch;

  // Voltou do Asaas: relê o estado até o webhook confirmar (sem estado novo, só o que o servidor já mostra).
  useEffect(() => {
    if (surface !== "confirming") return;
    const id = window.setInterval(() => {
      void refetchPayments();
    }, CONFIRMING_POLL_MS);
    return () => window.clearInterval(id);
  }, [surface, refetchPayments]);

  useEffect(() => {
    if (surface !== "active") return;
    for (const key of [
      qk.clinicCommercialCheckout(clinicId),
      qk.clinicBillingOverview(clinicId),
      qk.clinicBillingCharges(clinicId),
      qk.clinicBillingTimeline(clinicId),
      qk.clinicCommercialAccess(clinicId),
    ]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  }, [surface, clinicId, qc]);

  async function start() {
    setError(null);
    setOpening(true);
    try {
      const { hostedUrl } = await create.mutateAsync();
      navigate(hostedUrl);
      // Se a pessoa voltar com o botão do navegador, a tela não pode ficar presa em "Abrindo…".
      setOpening(false);
    } catch (err) {
      if (!isExpectedCardCheckoutError(err)) captureException(err, { source: "billing", scope: "hosted-card-checkout" });
      setError(cardCheckoutErrorView(err));
      setOpening(false);
    }
  }

  const busy = opening || create.isPending;

  return (
    <div className="min-w-0 rounded-lg border bg-muted/30 p-4" data-testid="billing-card-panel">
      <p className="flex items-center gap-2 text-sm font-medium">
        <CreditCard className="h-4 w-4 shrink-0" aria-hidden />
        {CARD_CHECKOUT_COPY.title}
      </p>

      {surface === "loading" ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground" role="status" data-testid="billing-card-loading">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />
          Carregando a situação do cartão…
        </p>
      ) : null}

      {surface === "active" ? (
        <div className="mt-3 space-y-1" role="status">
          <p className="flex items-center gap-2 text-sm font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden />
            {CARD_CHECKOUT_COPY.active}
          </p>
          <p className="text-sm text-muted-foreground">{CARD_CHECKOUT_COPY.activeBody}</p>
        </div>
      ) : null}

      {surface === "confirming" ? (
        <div className="mt-3 space-y-1" role="status">
          <p className="flex items-center gap-2 text-sm font-medium">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />
            {CARD_CHECKOUT_COPY.confirming}
          </p>
          <p className="text-sm text-muted-foreground">{CARD_CHECKOUT_COPY.confirmingBody}</p>
        </div>
      ) : null}

      {surface === "cta" || surface === "cancelled" || surface === "expired" ? (
        <div className="mt-3 space-y-3">
          {surface === "cancelled" ? (
            <p role="status" className="text-sm text-muted-foreground">{CARD_CHECKOUT_COPY.cancelled}</p>
          ) : null}
          {surface === "expired" ? (
            <p role="status" className="text-sm text-muted-foreground">{CARD_CHECKOUT_COPY.expired}</p>
          ) : null}
          <p className="text-sm text-muted-foreground">{CARD_CHECKOUT_COPY.intro}</p>
          <Button className="max-w-full" disabled={busy} onClick={() => void start()}>
            {busy ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                {CARD_CHECKOUT_COPY.opening}
              </>
            ) : (
              CARD_CHECKOUT_COPY.button
            )}
          </Button>
        </div>
      ) : null}

      {error ? (
        <div className="mt-3 space-y-2">
          <p role="alert" className="text-sm text-destructive">{error.message}</p>
          {error.needsBillingData ? (
            <Button type="button" variant="outline" size="sm" onClick={openBillingDataSection}>
              {CARD_CHECKOUT_COPY.completeData}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
