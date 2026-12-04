import { invokeOutbound } from "@/lib/api/billingPixCheckout";
import { createHostedCardCheckoutPayload, safeHostedCheckoutUrl } from "@/lib/domain/billingCardCheckout";

/** Pede ao servidor o link do checkout hospedado (o mesmo, se já houver um aberto). */
export async function createMyClinicHostedCardCheckout(clinicId: string): Promise<{ hostedUrl: string }> {
  const data = await invokeOutbound<{ hostedUrl?: unknown }>(createHostedCardCheckoutPayload(clinicId));
  const hostedUrl = safeHostedCheckoutUrl(data?.hostedUrl);
  if (!hostedUrl) throw new Error("invalid_hosted_url");
  return { hostedUrl };
}
