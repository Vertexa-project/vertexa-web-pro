// Caminho crítico do webhook: verificar assinatura → achar a clínica → deduplicar → gravar → responder. Sem IA, sem envio, sem espera.
import { parseWebhook, type EchoMessage, type InboundMessage, type StatusEvent } from "./payload.ts";
import { verifySignature } from "./signature.ts";

export interface IngestResult { inserted?: boolean; duplicate?: boolean; ignored?: string; clinic_id?: string; lead_id?: string; message_id?: string; media_pending?: boolean }

export interface WebhookDeps {
  /** O Verify Token é de alguma clínica no plano? */
  verifyTokenOk(token: string): Promise<boolean>;
  /** Existe App Secret gravado em alguma clínica? Sem nenhum, o canal inteiro está fechado (503). */
  anySecret(): Promise<boolean>;
  /** Dono do phone_number_id (nulo = desconhecido → descartar). appSecret nulo = clínica sem segredo (503). */
  resolvePhone(phoneNumberId: string): Promise<{ clinicId: string; appSecret: string | null; entitled: boolean } | null>;
  ingest(e: InboundMessage): Promise<IngestResult>;
  applyStatus(e: StatusEvent): Promise<unknown>;
  /** Eco do celular (coexistência): grava como saída, sem não lidas. */
  ingestEcho(e: EchoMessage): Promise<IngestResult>;
  /** Depois de responder: baixar a mídia para o bucket privado (best effort; a tela refaz sob demanda). */
  afterIngest?(e: InboundMessage | EchoMessage, r: IngestResult): void;
  maxBodyBytes?: number;
}

export interface WebhookRequest { method: string; url: string; signature: string | null; body: Uint8Array }
export interface WebhookResponse { status: number; body: string; contentType: string }

const json = (status: number, o: unknown): WebhookResponse => ({ status, body: JSON.stringify(o), contentType: "application/json" });
export const MAX_WEBHOOK_BYTES = 1_000_000;

export async function handleWebhook(req: WebhookRequest, deps: WebhookDeps): Promise<WebhookResponse> {
  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    const token = q.get("hub.verify_token");
    const challenge = q.get("hub.challenge");
    if (q.get("hub.mode") === "subscribe" && token && challenge && (await deps.verifyTokenOk(token))) {
      return { status: 200, body: challenge, contentType: "text/plain" };
    }
    return json(403, { error: "forbidden" });
  }
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  if (req.body.byteLength > (deps.maxBodyBytes ?? MAX_WEBHOOK_BYTES)) return json(413, { error: "payload_too_large" });

  // Canal fechado: nenhuma clínica tem App Secret → não dá para autenticar nada.
  if (!(await deps.anySecret())) return json(503, { error: "not_configured" });

  let parsed;
  try { parsed = parseWebhook(JSON.parse(new TextDecoder().decode(req.body))); } catch { return json(400, { error: "bad_json" }); }
  if (!parsed.valid) return json(400, { error: "bad_payload" });

  // Pré-autentica o envelope inteiro (todos os números citados) ANTES de gravar qualquer coisa.
  const owners = new Map<string, { clinicId: string; entitled: boolean }>();
  for (const pid of parsed.phoneNumberIds) {
    const o = await deps.resolvePhone(pid);
    if (!o) continue; // número desconhecido: descartado
    if (!o.appSecret) return json(503, { error: "no_app_secret" });
    if (!(await verifySignature(req.body, req.signature, o.appSecret))) return json(401, { error: "bad_signature" });
    owners.set(pid, { clinicId: o.clinicId, entitled: o.entitled });
  }
  if (parsed.phoneNumberIds.length === 0) return json(200, { ignored: "no_events" }); // só history/account_update etc.: nada a gravar
  if (owners.size === 0) return json(200, { ignored: "unknown_number" });

  let messages = 0, echoes = 0, statuses = 0, duplicates = 0, ignored = 0;
  for (const e of parsed.events) {
    const owner = owners.get(e.phoneNumberId);
    if (!owner || !owner.entitled) { ignored++; continue; }
    if (e.kind === "message") {
      const r = await deps.ingest(e);
      if (r.duplicate) duplicates++;
      else if (r.inserted) { messages++; deps.afterIngest?.(e, r); }
      else ignored++;
    } else if (e.kind === "echo") {
      const r = await deps.ingestEcho(e);
      if (r.duplicate) duplicates++;
      else if (r.inserted) { echoes++; deps.afterIngest?.(e, r); }
      else ignored++;
    } else {
      await deps.applyStatus(e);
      statuses++;
    }
  }
  return json(200, { messages, echoes, statuses, duplicates, ignored });
}
