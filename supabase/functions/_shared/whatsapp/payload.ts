// Corpo do webhook da Meta (WhatsApp Business Account) → eventos simples. Nada daqui grava: só lê o formato.
export interface InboundMessage {
  kind: "message";
  phoneNumberId: string;
  wamid: string;
  from: string;
  profileName: string | null;
  type: string;
  body: string | null;
  mediaId: string | null;
  mime: string | null;
  filename: string | null;
  ts: Date;
}
export interface StatusEvent {
  kind: "status";
  phoneNumberId: string;
  wamid: string;
  status: "sent" | "delivered" | "read" | "failed";
  ts: Date;
  error: string | null;
}
/** Mensagem enviada pelo celular da clínica (campo smb_message_echoes): saída que não passou pelo Vertexa. */
export interface EchoMessage {
  kind: "echo";
  phoneNumberId: string;
  wamid: string;
  to: string;
  type: string;
  body: string | null;
  mediaId: string | null;
  mime: string | null;
  filename: string | null;
  ts: Date;
}
export type WaEvent = InboundMessage | StatusEvent | EchoMessage;

type J = Record<string, unknown>;
const isObj = (v: unknown): v is J => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function toDate(ts: unknown): Date {
  const n = typeof ts === "string" ? Number(ts) : typeof ts === "number" ? ts : NaN;
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : new Date();
}

const MEDIA_TYPES = ["image", "audio", "video", "document", "sticker"] as const;

interface Content { type: string; body: string | null; mediaId: string | null; mime: string | null; filename: string | null }

/** Tipo + texto/legenda + mídia de uma mensagem (igual para recebida e para eco do celular). Reação não é conversa (null). */
function parseContent(m: J): Content | null {
  const type = str(m.type) ?? "text";
  let body: string | null = null;
  let mediaId: string | null = null;
  let mime: string | null = null;
  let filename: string | null = null;
  if (type === "text" && isObj(m.text)) body = str(m.text.body);
  else if ((MEDIA_TYPES as readonly string[]).includes(type) && isObj(m[type])) {
    const o = m[type] as J;
    mediaId = str(o.id);
    mime = str(o.mime_type);
    filename = str(o.filename);
    body = str(o.caption);
  } else if (type === "button" && isObj(m.button)) body = str(m.button.text);
  else if (type === "interactive" && isObj(m.interactive)) {
    const i = m.interactive as J;
    const r = isObj(i.button_reply) ? i.button_reply : isObj(i.list_reply) ? i.list_reply : null;
    body = r ? str(r.title) : null;
  } else if (type === "location" && isObj(m.location)) {
    const l = m.location as J;
    body = `📍 Localização: ${l.latitude}, ${l.longitude}${str(l.name) ? ` (${str(l.name)})` : ""}`;
  } else if (type === "reaction") return null; // reação não é conversa
  else if (type !== "text") body = "[mensagem não suportada pelo painel: veja no celular]";
  return { type, body, mediaId, mime, filename };
}

function parseMessage(phoneNumberId: string, m: J, names: Map<string, string>): InboundMessage | null {
  const wamid = str(m.id);
  const from = str(m.from);
  if (!wamid || !from) return null;
  const c = parseContent(m);
  if (!c) return null;
  return { kind: "message", phoneNumberId, wamid, from, profileName: names.get(from) ?? null, ...c, ts: toDate(m.timestamp) };
}

/** Eco: mensagem que a clínica mandou pelo app do celular (coexistência). `to` é o cliente. */
function parseEcho(phoneNumberId: string, m: J): EchoMessage | null {
  const wamid = str(m.id);
  const to = str(m.to);
  if (!wamid || !to) return null;
  const c = parseContent(m);
  if (!c) return null;
  return { kind: "echo", phoneNumberId, wamid, to, ...c, ts: toDate(m.timestamp) };
}

function parseStatus(phoneNumberId: string, s: J): StatusEvent | null {
  const wamid = str(s.id);
  const status = str(s.status);
  if (!wamid || !status || !["sent", "delivered", "read", "failed"].includes(status)) return null;
  let error: string | null = null;
  if (status === "failed") {
    const e = arr(s.errors).find(isObj) as J | undefined;
    error = e ? [e.code, str(e.title) ?? str(e.message)].filter(Boolean).join(" · ") || "Falha informada pela Meta" : "Falha informada pela Meta";
  }
  return { kind: "status", phoneNumberId, wamid, status: status as StatusEvent["status"], ts: toDate(s.timestamp), error };
}

/** Devolve os eventos e todos os phone_number_id citados (para achar o dono e o App Secret ANTES de gravar). `valid=false` = corpo que não é da Meta. */
export function parseWebhook(json: unknown): { valid: boolean; events: WaEvent[]; phoneNumberIds: string[] } {
  if (!isObj(json) || json.object !== "whatsapp_business_account") return { valid: false, events: [], phoneNumberIds: [] };
  const events: WaEvent[] = [];
  const ids = new Set<string>();
  for (const entry of arr(json.entry)) {
    if (!isObj(entry)) continue;
    for (const change of arr(entry.changes)) {
      if (!isObj(change) || !isObj(change.value)) continue;
      // Só "messages" e "smb_message_echoes" viram evento. history, smb_app_state_sync, account_update etc.: ignorados (200), nunca importados.
      const field = change.field ?? "messages";
      if (field !== "messages" && field !== "smb_message_echoes") continue;
      const v = change.value as J;
      const pid = isObj(v.metadata) ? str(v.metadata.phone_number_id) : null;
      if (!pid) return { valid: false, events: [], phoneNumberIds: [] };
      ids.add(pid);
      const names = new Map<string, string>();
      for (const c of arr(v.contacts)) if (isObj(c)) { const wa = str(c.wa_id); const n = isObj(c.profile) ? str(c.profile.name) : null; if (wa && n) names.set(wa, n); }
      for (const m of arr(v.messages)) if (isObj(m)) { const e = parseMessage(pid, m, names); if (e) events.push(e); }
      for (const m of arr(v.message_echoes)) if (isObj(m)) { const e = parseEcho(pid, m); if (e) events.push(e); }
      for (const s of arr(v.statuses)) if (isObj(s)) { const e = parseStatus(pid, s); if (e) events.push(e); }
    }
  }
  return { valid: true, events, phoneNumberIds: [...ids] };
}
