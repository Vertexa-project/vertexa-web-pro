// Despacho da fila de saída. Regra de ouro: só quem consegue pending→sending envia; resposta ambígua vira "uncertain" e NUNCA é reenviada sozinha.
import { friendlyGraphError, GraphError, sendMessage, type FetchLike } from "./graph.ts";

export interface ClaimedRow { id: string; clinic_id: string; kind: "text" | "template"; payload: Record<string, unknown>; to: string; message_id: string }
export interface Secrets { phone_number_id: string | null; waba_id: string | null; app_secret: string | null; access_token: string | null; status: string }

export interface DispatchDeps {
  claim(id: string): Promise<ClaimedRow | null>;
  finish(id: string, outcome: "sent" | "failed" | "uncertain", wamid: string | null, error: string | null): Promise<void>;
  secrets(clinicId: string): Promise<Secrets | null>;
  fetchImpl: FetchLike;
  buildPayload(row: ClaimedRow): unknown;
}

export type DispatchOutcome = { id: string; outcome: "sent" | "failed" | "uncertain" | "skipped"; wamid?: string; error?: string };

export async function dispatchOne(id: string, d: DispatchDeps): Promise<DispatchOutcome> {
  const row = await d.claim(id);
  if (!row) return { id, outcome: "skipped" }; // outro despacho já pegou (ou já foi enviada)
  const sec = await d.secrets(row.clinic_id);
  if (!sec || !sec.access_token || !sec.phone_number_id || sec.status !== "connected") {
    const error = "O WhatsApp da clínica não está conectado.";
    await d.finish(id, "failed", null, error);
    return { id, outcome: "failed", error };
  }
  try {
    const { wamid } = await sendMessage(d.fetchImpl, sec.phone_number_id, sec.access_token, d.buildPayload(row));
    await d.finish(id, "sent", wamid, null);
    return { id, outcome: "sent", wamid };
  } catch (e) {
    const ge = e instanceof GraphError ? e : new GraphError(e instanceof Error ? e.message : "erro", "other", 0, null, true);
    const error = friendlyGraphError(ge);
    const outcome = ge.ambiguous ? "uncertain" : "failed";
    await d.finish(id, outcome, null, ge.ambiguous ? `${error} Confira no celular antes de reenviar.` : error);
    return { id, outcome, error };
  }
}

export async function dispatchMany(ids: string[], d: DispatchDeps): Promise<DispatchOutcome[]> {
  const out: DispatchOutcome[] = [];
  for (const id of ids) out.push(await dispatchOne(id, d)); // em ordem: as peças de um texto longo saem na ordem certa
  return out;
}
