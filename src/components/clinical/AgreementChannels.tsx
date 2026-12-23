// Quadro #3428 C11: por onde os combinados vão e por onde foram.
import { useQuery } from "@tanstack/react-query";

import { getChannelFacts, listDeliveries, type Delivery } from "@/lib/api/agreementChannels";
import { formatDateTimeBr } from "@/lib/clinical/display";
import { CHANNEL_NAME, planChannels } from "../../../supabase/functions/_shared/comms/channels";

export function ChannelPreview({ patientId }: { patientId: string }) {
  const q = useQuery({ queryKey: ["clinical", "channels", patientId], queryFn: () => getChannelFacts(patientId), retry: false });
  if (q.isError) return <p role="alert" className="text-sm text-destructive">Não foi possível conferir os canais. Os combinados ficam salvos no app.</p>;
  if (!q.data) return <p className="text-sm text-muted-foreground">Conferindo os canais…</p>;
  const plan = planChannels(q.data);
  return (
    <div className="min-w-0 space-y-2 rounded-md border bg-muted/40 p-3 text-sm" data-testid="channel-plan">
      <p className="font-medium">Por onde vai</p>
      <p>Os combinados ficam salvos no app do paciente.</p>
      <p>{plan.notice === "app" ? "O paciente recebe pelo app." : plan.notice ? `O paciente recebe um aviso com o link por ${CHANNEL_NAME[plan.notice]}, sem dado clínico.` : "Nenhum canal para avisar o paciente agora."}</p>
      {plan.notice !== "app" ? (
        <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
          {plan.channels.filter((c) => c.reason).map((c) => <li key={c.channel} className="break-words">{CHANNEL_NAME[c.channel]}: {c.reason}</li>)}
        </ul>
      ) : null}
    </div>
  );
}

const STATUS: Record<Delivery["status"], string> = { sent: "enviado", pending: "aguardando envio", simulated: "simulado, nada saiu", failed: "não foi" };

export function deliveryText(d: Delivery, hasApp: boolean | undefined): string {
  if (d.channel === "app") return hasApp === false ? "App: salvo; o paciente ainda não usa o app" : "App: enviado";
  return `${CHANNEL_NAME[d.channel]}: ${STATUS[d.status]}${d.error ? `. ${d.error}` : ""}`;
}

export function DeliveryHistory({ patientId, sendIds }: { patientId: string; sendIds: string[] }) {
  const facts = useQuery({ queryKey: ["clinical", "channels", patientId], queryFn: () => getChannelFacts(patientId), retry: false });
  const q = useQuery({ queryKey: ["clinical", "deliveries", sendIds], queryFn: () => listDeliveries(sendIds), enabled: sendIds.length > 0, retry: false });
  if (!q.data?.length) return null;
  const onlySaved = facts.data && planChannels(facts.data).notice === null && q.data.every((d) => d.channel === "app");
  return (
    <div className="space-y-1 text-sm" data-testid="delivery-history">
      <p className="font-medium">Por onde foi</p>
      <ul className="space-y-0.5 text-muted-foreground">
        {q.data.map((d) => <li key={d.id} className="break-words">{formatDateTimeBr(d.created_at)} · {deliveryText(d, facts.data?.has_app)}</li>)}
      </ul>
      {onlySaved ? <p className="break-words text-muted-foreground">Sem aviso fora do app: {planChannels(facts.data).channels.map((c) => `${CHANNEL_NAME[c.channel]}: ${c.reason}`).join(" ")}</p> : null}
    </div>
  );
}
