// Cliente mínimo da Graph API (WhatsApp Cloud). fetch é injetado: testável sem rede. Nunca loga token.
export const GRAPH_VERSION = "v25.0";
const GRAPH = "https://graph.facebook.com";
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type GraphErrorKind = "auth" | "permission" | "rate" | "recipient" | "window" | "template" | "param" | "network" | "server" | "other";

export class GraphError extends Error {
  constructor(message: string, public kind: GraphErrorKind, public status: number, public code: number | null, public ambiguous: boolean) {
    super(message);
    this.name = "GraphError";
  }
}

/** Texto para a pessoa, sem jargão. */
export function friendlyGraphError(e: GraphError): string {
  switch (e.kind) {
    case "auth": return "O token da Meta venceu ou está errado. Gere um novo token do usuário do sistema e salve de novo.";
    case "permission": return "O token não tem permissão para este número. Confira se o usuário do sistema tem o WhatsApp e acesso à conta.";
    case "rate": return "A Meta pediu para esperar um pouco (limite de envio). Tente de novo em alguns minutos.";
    case "recipient": return "A Meta não aceitou este número de destino.";
    case "window": return "Fora da janela de 24 horas: só dá para enviar um modelo aprovado.";
    case "template": return "O modelo não está aprovado ou não existe nesta conta.";
    case "param": return "A Meta recusou os dados enviados (ID, formato ou variáveis do modelo).";
    case "network": return "Sem resposta da Meta (rede ou tempo esgotado).";
    case "server": return "A Meta está com instabilidade. Tente de novo mais tarde.";
    default: return e.message || "Erro da Meta.";
  }
}

export function classifyGraphError(status: number, code: number | null): GraphErrorKind {
  if (code === 190 || code === 102 || status === 401) return "auth";
  if (code === 10 || code === 200 || code === 299 || (code !== null && code >= 200 && code <= 299) || status === 403) return "permission";
  if (code === 4 || code === 17 || code === 80007 || code === 130429 || code === 131048 || code === 131056 || status === 429) return "rate";
  if (code === 131026 || code === 131030 || code === 131021) return "recipient";
  if (code === 131047) return "window";
  if (code === 132000 || code === 132001 || code === 132005 || code === 132012 || code === 132015 || code === 132016) return "template";
  if (code === 100 || code === 33 || status === 400 || status === 404) return "param";
  if (status >= 500) return "server";
  return "other";
}

async function parse(res: Response): Promise<Record<string, unknown>> {
  try { return (await res.json()) as Record<string, unknown>; } catch { return {}; }
}

function toError(res: Response, json: Record<string, unknown>): GraphError {
  const err = (json.error ?? {}) as Record<string, unknown>;
  const code = typeof err.code === "number" ? err.code : null;
  const msg = typeof err.message === "string" ? err.message : `Graph ${res.status}`;
  const kind = classifyGraphError(res.status, code);
  // 5xx: a Meta pode ter processado. Só 4xx com erro definido é recusa certa.
  return new GraphError(msg, kind, res.status, code, res.status >= 500);
}

async function call(f: FetchLike, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    return await f(url, { ...init, signal: ctl.signal });
  } catch (e) {
    throw new GraphError(e instanceof Error ? e.message : "rede", "network", 0, null, true);
  } finally {
    clearTimeout(t);
  }
}

export const graphUrl = (path: string, version = GRAPH_VERSION) => `${GRAPH}/${version}/${path.replace(/^\//, "")}`;

export async function graphGet(f: FetchLike, path: string, token: string, timeoutMs = 12000): Promise<Record<string, unknown>> {
  const res = await call(f, graphUrl(path), { method: "GET", headers: { Authorization: `Bearer ${token}` } }, timeoutMs);
  const json = await parse(res);
  if (!res.ok) throw toError(res, json);
  return json;
}

export interface PhoneInfo { displayPhone: string | null; verifiedName: string | null; quality: string | null; status: string | null; isOnBizApp: boolean | null }

export async function getPhoneNumber(f: FetchLike, phoneNumberId: string, token: string): Promise<PhoneInfo> {
  const j = await graphGet(f, `${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating,status,is_on_biz_app,platform_type`, token);
  return {
    displayPhone: typeof j.display_phone_number === "string" ? j.display_phone_number : null,
    verifiedName: typeof j.verified_name === "string" ? j.verified_name : null,
    quality: typeof j.quality_rating === "string" ? j.quality_rating : null,
    status: typeof j.status === "string" ? j.status : null,
    isOnBizApp: typeof j.is_on_biz_app === "boolean" ? j.is_on_biz_app : null,
  };
}

// ───────── Embedded Signup (coexistência): troca do code, inscrição do app na WABA
/** Versão da Graph usada no Embedded Signup (a mesma do FB.init na tela). */
export const ES_GRAPH_VERSION = "v23.0";

/** code do Embedded Signup → token de negócio da clínica. O App Secret vai na URL (exigência da Meta) e NUNCA é logado. */
export async function exchangeCode(f: FetchLike, appId: string, appSecret: string, code: string, timeoutMs = 12000): Promise<string> {
  const q = new URLSearchParams({ client_id: appId, client_secret: appSecret, code });
  const res = await call(f, graphUrl(`oauth/access_token?${q.toString()}`, ES_GRAPH_VERSION), { method: "GET" }, timeoutMs);
  const json = await parse(res);
  if (!res.ok) throw toError(res, json);
  const token = typeof json.access_token === "string" ? json.access_token : "";
  if (!token) throw new GraphError("Resposta da Meta sem token", "other", res.status, null, false);
  return token;
}

/** Inscreve o app do Vertexa nos eventos da WABA da clínica. No coexist NÃO se chama /register: o número já está registrado. */
export async function subscribeApp(f: FetchLike, wabaId: string, token: string, timeoutMs = 12000): Promise<void> {
  const res = await call(f, graphUrl(`${wabaId}/subscribed_apps`, ES_GRAPH_VERSION), { method: "POST", headers: { Authorization: `Bearer ${token}` } }, timeoutMs);
  const json = await parse(res);
  if (!res.ok) throw toError(res, json);
  if (json.success === false) throw new GraphError("A Meta não inscreveu o app na conta.", "other", res.status, null, false);
}

/** O número pertence mesmo a esta conta (WABA)? Lê a lista de números da WABA. */
export async function wabaHasPhone(f: FetchLike, wabaId: string, phoneNumberId: string, token: string): Promise<boolean> {
  const j = await graphGet(f, `${wabaId}/phone_numbers?fields=id&limit=50`, token);
  const data = Array.isArray(j.data) ? (j.data as Array<Record<string, unknown>>) : [];
  return data.some((p) => p.id === phoneNumberId);
}

/** Número da coexistência quando o popup só devolve a conta (o evento documentado da Meta traz apenas waba_id): o que está no app do celular ou o único da conta. */
export async function findWabaPhone(f: FetchLike, wabaId: string, token: string): Promise<{ id: string } | { error: "none" | "many" }> {
  const j = await graphGet(f, `${wabaId}/phone_numbers?fields=id,is_on_biz_app&limit=50`, token);
  const all = (Array.isArray(j.data) ? (j.data as Array<Record<string, unknown>>) : []).filter((p) => typeof p.id === "string" && /^\d{5,25}$/.test(p.id));
  const onApp = all.filter((p) => p.is_on_biz_app === true);
  const pick = onApp.length > 0 ? onApp : all;
  if (pick.length === 1) return { id: pick[0].id as string };
  return { error: pick.length === 0 ? "none" : "many" };
}

/** A Meta exige pedir a sincronização do app do celular em até 24 h depois de conectar. O webhook ignora contatos e histórico: nada antigo é importado. */
export async function requestAppSync(f: FetchLike, phoneNumberId: string, token: string, timeoutMs = 12000): Promise<void> {
  for (const sync_type of ["smb_app_state_sync", "history"]) {
    const res = await call(f, graphUrl(`${phoneNumberId}/smb_app_data`), { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", sync_type }) }, timeoutMs);
    if (!res.ok) throw toError(res, await parse(res));
  }
}

// ───────── Modelos
export interface TemplateVar { key: string; named: boolean; index: number }
export interface WaTemplate { name: string; language: string; category: string | null; body: string; variables: TemplateVar[]; hasMedia: boolean; hasButtons: boolean }

/** Variáveis do corpo: {{1}} posicionais ou {{nome}} nomeadas, na ordem em que aparecem, sem repetir. */
export function templateVariables(body: string): TemplateVar[] {
  const out: TemplateVar[] = [];
  const seen = new Set<string>();
  for (const m of body.matchAll(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g)) {
    const key = m[1];
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, named: !/^\d+$/.test(key), index: out.length });
  }
  return out;
}

export function renderTemplate(body: string, values: Record<string, string>): string {
  return body.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_, k: string) => values[k] ?? "");
}

export function mapTemplates(json: Record<string, unknown>): WaTemplate[] {
  const data = Array.isArray(json.data) ? (json.data as Array<Record<string, unknown>>) : [];
  const out: WaTemplate[] = [];
  for (const t of data) {
    if (t.status !== "APPROVED" || typeof t.name !== "string" || typeof t.language !== "string") continue;
    const comps = Array.isArray(t.components) ? (t.components as Array<Record<string, unknown>>) : [];
    const body = comps.find((c) => c.type === "BODY");
    const header = comps.find((c) => c.type === "HEADER");
    const text = body && typeof body.text === "string" ? body.text : "";
    out.push({
      name: t.name, language: t.language, category: typeof t.category === "string" ? t.category : null, body: text, variables: templateVariables(text),
      hasMedia: Boolean(header && header.format && header.format !== "TEXT"), hasButtons: comps.some((c) => c.type === "BUTTONS"),
    });
  }
  return out;
}

export async function listApprovedTemplates(f: FetchLike, wabaId: string, token: string, name?: string): Promise<WaTemplate[]> {
  const q = `${wabaId}/message_templates?fields=name,status,language,category,components&limit=200${name ? `&name=${encodeURIComponent(name)}` : ""}`;
  return mapTemplates(await graphGet(f, q, token));
}

// ───────── Envio
export function buildTextPayload(to: string, text: string) {
  return { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body: text } };
}

/** values: chave da variável → texto. Vazio vira "-" (a Meta recusa parâmetro vazio); quebra de linha/tabulação viram espaço. */
export function buildTemplatePayload(to: string, tpl: { name: string; language: string; variables: TemplateVar[] }, values: Record<string, string>) {
  const clean = (v: string) => (v.replace(/[\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim().slice(0, 1000) || "-");
  const params = tpl.variables.map((v) => (v.named ? { type: "text", parameter_name: v.key, text: clean(values[v.key] ?? "") } : { type: "text", text: clean(values[v.key] ?? "") }));
  return {
    messaging_product: "whatsapp", to, type: "template",
    template: { name: tpl.name, language: { code: tpl.language }, components: params.length ? [{ type: "body", parameters: params }] : [] },
  };
}

export async function sendMessage(f: FetchLike, phoneNumberId: string, token: string, payload: unknown, timeoutMs = 15000): Promise<{ wamid: string }> {
  const res = await call(f, graphUrl(`${phoneNumberId}/messages`), {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(payload),
  }, timeoutMs);
  const json = await parse(res);
  if (!res.ok) throw toError(res, json);
  const msgs = Array.isArray(json.messages) ? (json.messages as Array<Record<string, unknown>>) : [];
  const wamid = msgs[0] && typeof msgs[0].id === "string" ? (msgs[0].id as string) : null;
  // 200 sem wamid: a Meta pode ter aceitado. Ambíguo, nunca reenviar sozinho.
  if (!wamid) throw new GraphError("Resposta da Meta sem identificador da mensagem", "other", res.status, null, true);
  return { wamid };
}

// ───────── Mídia recebida
const MEDIA_HOSTS = [".fbsbx.com", ".fbcdn.net", ".whatsapp.net", ".facebook.com"];
export const MAX_MEDIA_BYTES = 16 * 1024 * 1024;
const MEDIA_MIME = /^(image\/(jpeg|png|webp|gif)|audio\/(ogg|mpeg|mp4|aac|amr|opus)|video\/(mp4|3gpp)|application\/(pdf|msword|vnd\.[\w.+-]+)|text\/plain)(;.*)?$/i;

export function mediaHostAllowed(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && MEDIA_HOSTS.some((h) => u.hostname === h.slice(1) || u.hostname.endsWith(h));
  } catch { return false; }
}
export const mediaMimeAllowed = (mime: string | null | undefined) => Boolean(mime && MEDIA_MIME.test(mime.trim()));

export function extForMime(mime: string): string {
  const m = mime.split(";")[0].trim().toLowerCase();
  const map: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "audio/amr": "amr", "video/mp4": "mp4", "application/pdf": "pdf", "text/plain": "txt" };
  return map[m] ?? "bin";
}

/** GET /{media-id} → url temporária → baixa com o token. Sem redirecionar, host fixo, tamanho e tipo limitados. */
export async function downloadMedia(f: FetchLike, mediaId: string, token: string): Promise<{ bytes: Uint8Array; mime: string }> {
  if (!/^\d{5,30}$/.test(mediaId)) throw new GraphError("media id inválido", "param", 400, null, false);
  const meta = await graphGet(f, mediaId, token);
  const url = typeof meta.url === "string" ? meta.url : "";
  const mime = typeof meta.mime_type === "string" ? meta.mime_type : "";
  const size = typeof meta.file_size === "number" ? meta.file_size : 0;
  if (!mediaHostAllowed(url)) throw new GraphError("endereço de mídia não permitido", "param", 400, null, false);
  if (!mediaMimeAllowed(mime)) throw new GraphError("tipo de mídia não permitido", "param", 400, null, false);
  if (size > MAX_MEDIA_BYTES) throw new GraphError("mídia grande demais", "param", 400, null, false);
  const res = await call(f, url, { method: "GET", headers: { Authorization: `Bearer ${token}` }, redirect: "error" }, 20000);
  if (!res.ok) throw toError(res, {});
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > MAX_MEDIA_BYTES) throw new GraphError("mídia grande demais", "param", 400, null, false);
  return { bytes: buf, mime };
}
