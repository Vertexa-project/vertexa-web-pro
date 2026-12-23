// Ações da tela (Edge Function whatsapp-admin, verify_jwt=true). Quem pode agir é decidido pelo BANCO (wa_check_access / wa_send_prepare
// rodam com o JWT da pessoa); aqui só se fala com a Meta e se despacha a fila. Dependências injetadas: testável sem rede nem banco.
import { dispatchMany, type ClaimedRow, type DispatchDeps, type DispatchOutcome, type Secrets } from "./dispatch.ts";
import {
  buildTemplatePayload, buildTextPayload, exchangeCode, findWabaPhone, friendlyGraphError, GraphError, getPhoneNumber, listApprovedTemplates, renderTemplate, requestAppSync, subscribeApp, wabaHasPhone,
  type FetchLike, type TemplateVar, type WaTemplate,
} from "./graph.ts";
import { MEDIA_BUCKET, storeInboundMedia, type MediaDeps } from "./media.ts";
import { splitText, WA_MAX_PARTS } from "./text.ts";

export interface PrepareRow { outbox_id: string; message_id: string; status: string; duplicate: boolean }
export interface MediaRef { clinic_id: string; lead_id: string; media_id: string | null; media_mime: string | null; media_path: string | null; media_state: string; direction: string }
export class DbError extends Error { constructor(public hint: string, message?: string) { super(message ?? hint); } }

/** Segredos da PLATAFORMA (app Vertexa na Meta), um só para todas as clínicas. Vindos do ambiente da função; nulo = recurso desligado. */
export interface EsEnv { appId: string | null; appSecret: string | null; configId: string | null }

export interface AdminDeps {
  fetchImpl: FetchLike;
  esEnv(): EsEnv;
  /** Grava a conexão COMO O USUÁRIO (wa_save_connection confere admin e plano). */
  saveConnection(a: { clinicId: string; phoneNumberId: string; wabaId: string; appSecret: string; accessToken: string }): Promise<void>;
  /** RPC como o usuário: lança DbError(hint) se não pode. */
  checkAccess(clinicId: string, admin: boolean): Promise<void>;
  secrets(clinicId: string): Promise<Secrets | null>;
  applyCheck(clinicId: string, ok: boolean, displayPhone: string | null, verifiedName: string | null, quality: string | null, error: string | null): Promise<void>;
  prepare(a: { clinicId: string; leadId: string; requestId: string; kind: "text" | "template"; parts: string[] | null; template: Record<string, unknown> | null }): Promise<PrepareRow[]>;
  retry(clinicId: string, messageId: string): Promise<string>;
  pending(clinicId: string): Promise<string[]>;
  dispatch: Omit<DispatchDeps, "buildPayload" | "fetchImpl">;
  mediaRef(messageId: string): Promise<MediaRef>;
  media: Omit<MediaDeps, "fetchImpl">;
  signedUrl(path: string): Promise<string>;
}

export interface AdminResponse { status: number; body: Record<string, unknown> }
const DIGITS = /^[0-9]{5,25}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ok = (body: Record<string, unknown>, status = 200): AdminResponse => ({ status, body });
const fail = (status: number, error: string, message?: string): AdminResponse => ({ status, body: { error, ...(message ? { message } : {}) } });

const HINT_STATUS: Record<string, number> = {
  WA_NOT_AUTHENTICATED: 401, WA_FORBIDDEN: 403, WA_ADMIN_ONLY: 403, WA_PLAN_REQUIRED: 403, WA_LEAD_NOT_FOUND: 404, WA_MESSAGE_NOT_FOUND: 404,
  WA_WINDOW_CLOSED: 409, WA_NOT_CONNECTED: 409, WA_NOT_RETRYABLE: 409, WA_BAD_TEXT: 422, WA_BAD_TEMPLATE: 422,
  WA_PHONE_IN_USE: 409, WA_BAD_PHONE_NUMBER_ID: 422, WA_BAD_WABA_ID: 422, WA_BAD_APP_SECRET: 422, WA_BAD_TOKEN: 422,
};

export function buildOutboundPayload(row: ClaimedRow): unknown {
  if (row.kind === "template") {
    const t = (row.payload.template ?? {}) as { name: string; language: string; variables: TemplateVar[]; values: Record<string, string> };
    return buildTemplatePayload(row.to, { name: t.name, language: t.language, variables: t.variables ?? [] }, t.values ?? {});
  }
  return buildTextPayload(row.to, String(row.payload.text ?? ""));
}

function mapError(e: unknown): AdminResponse {
  if (e instanceof DbError) return fail(HINT_STATUS[e.hint] ?? 400, e.hint);
  if (e instanceof GraphError) return fail(e.kind === "auth" || e.kind === "permission" ? 422 : 502, `META_${e.kind.toUpperCase()}`, friendlyGraphError(e));
  return fail(500, "internal");
}

async function dispatch(ids: string[], d: AdminDeps): Promise<DispatchOutcome[]> {
  return dispatchMany(ids, { ...d.dispatch, fetchImpl: d.fetchImpl, buildPayload: buildOutboundPayload });
}

function str(v: unknown, max = 5000): string | null { return typeof v === "string" && v.length <= max ? v : null; }

export async function handleAdmin(input: unknown, d: AdminDeps): Promise<AdminResponse> {
  const i = (typeof input === "object" && input ? input : {}) as Record<string, unknown>;
  const action = str(i.action, 30);
  try {
    if (action === "media") {
      const mid = str(i.message_id, 40);
      if (!mid || !UUID.test(mid)) return fail(422, "bad_message_id");
      const ref = await d.mediaRef(mid); // RPC como o usuário: papel + plano + clínica da mensagem
      let path = ref.media_state === "stored" ? ref.media_path : null;
      if (!path) {
        if (!ref.media_id) return fail(404, "no_media"); // recebida ou eco do celular; saída do Vertexa não tem media_id
        const r = await storeInboundMedia({ messageId: mid, clinicId: ref.clinic_id, leadId: ref.lead_id, mediaId: ref.media_id }, { ...d.media, fetchImpl: d.fetchImpl });
        if (!r.ok || !r.path) return fail(502, "media_unavailable", "Não foi possível baixar a mídia da Meta agora. Tente de novo.");
        path = r.path;
      }
      return ok({ url: await d.signedUrl(path), mime: ref.media_mime, bucket: MEDIA_BUCKET });
    }

    const clinicId = str(i.clinic_id, 40);
    if (!clinicId || !UUID.test(clinicId)) return fail(422, "bad_clinic_id");

    if (action === "check") {
      await d.checkAccess(clinicId, true);
      const sec = await d.secrets(clinicId);
      if (!sec?.phone_number_id || !sec.waba_id || !sec.access_token || !sec.app_secret) return fail(422, "WA_INCOMPLETE", "Preencha App Secret, token, Phone Number ID e WABA ID e salve antes de conferir.");
      try {
        const info = await getPhoneNumber(d.fetchImpl, sec.phone_number_id, sec.access_token);
        if (!(await wabaHasPhone(d.fetchImpl, sec.waba_id, sec.phone_number_id, sec.access_token))) throw new GraphError("Este número não pertence à conta (WABA ID) informada.", "param", 400, null, false);
        await d.applyCheck(clinicId, true, info.displayPhone, info.verifiedName, info.quality, null);
        return ok({ connected: true, display_phone: info.displayPhone, verified_name: info.verifiedName, quality: info.quality, number_status: info.status });
      } catch (e) {
        if (!(e instanceof GraphError)) throw e;
        const msg = e.kind === "param" && e.message.startsWith("Este número") ? e.message : friendlyGraphError(e);
        await d.applyCheck(clinicId, false, null, null, null, msg);
        return ok({ connected: false, error: msg });
      }
    }

    if (action === "es_config") { // dados PÚBLICOS para abrir o Embedded Signup; o App Secret nunca sai daqui
      await d.checkAccess(clinicId, true);
      const e = d.esEnv();
      const enabled = Boolean(e.appId && e.appSecret && e.configId);
      return ok({ enabled, app_id: enabled ? e.appId : null, config_id: enabled ? e.configId : null });
    }

    if (action === "es_complete") {
      await d.checkAccess(clinicId, true);
      const e = d.esEnv();
      if (!e.appId || !e.appSecret || !e.configId) return fail(409, "feature_disabled", "A conexão rápida ainda não foi liberada para o app Vertexa na Meta.");
      const code = str(i.code, 2048), wabaId = str(i.waba_id, 30);
      // Na coexistência a Meta devolve só a conta; o número vem depois, pela lista da própria conta.
      const given = i.phone_number_id === undefined || i.phone_number_id === null ? null : str(i.phone_number_id, 30) ?? "";
      if (!code || !/^[A-Za-z0-9._~-]{10,2048}$/.test(code)) return fail(422, "bad_code");
      if (!wabaId || !DIGITS.test(wabaId)) return fail(422, "bad_waba_id");
      if (given !== null && !DIGITS.test(given)) return fail(422, "bad_phone_number_id");
      try {
        let token: string;
        try { token = await exchangeCode(d.fetchImpl, e.appId, e.appSecret, code); } catch (x) {
          if (!(x instanceof GraphError) || x.kind === "network" || x.kind === "server") throw x;
          return fail(422, "META_CODE_REJECTED", "A Meta recusou a conexão (o código venceu ou já foi usado). Clique em Conectar com a Meta e tente de novo.");
        }
        await subscribeApp(d.fetchImpl, wabaId, token);
        let pid = given;
        if (pid === null) {
          const found = await findWabaPhone(d.fetchImpl, wabaId, token);
          if ("error" in found) {
            return found.error === "none"
              ? fail(422, "WA_NO_PHONE", "A conta foi reconhecida, mas a Meta ainda não mostra nenhum número nela. Espere alguns minutos e conecte de novo.")
              : fail(422, "WA_MANY_PHONES", "Esta conta do WhatsApp tem mais de um número. Conecte de novo e escolha, na janela da Meta, a conta que tem só o número da clínica.");
          }
          pid = found.id;
        }
        const info = await getPhoneNumber(d.fetchImpl, pid, token);
        if (given !== null && !(await wabaHasPhone(d.fetchImpl, wabaId, pid, token))) return fail(422, "WA_PHONE_NOT_IN_WABA", "Este número não pertence à conta do WhatsApp Business informada.");
        // Mesma gravação da tela manual (confere admin e plano com o JWT da pessoa); App Secret = o da plataforma.
        await d.saveConnection({ clinicId, phoneNumberId: pid, wabaId, appSecret: e.appSecret, accessToken: token });
        await d.applyCheck(clinicId, true, info.displayPhone, info.verifiedName, info.quality, null);
        // Falha aqui não desfaz a conexão: o número já está gravado e recebendo.
        if (info.isOnBizApp === true) await requestAppSync(d.fetchImpl, pid, token).catch((x) => console.warn("wa_app_sync", x instanceof GraphError ? x.code : "erro"));
        return ok({ connected: true, display_phone: info.displayPhone, verified_name: info.verifiedName, coexistence: info.isOnBizApp === true });
      } catch (err) {
        if (err instanceof GraphError) return fail(err.kind === "network" || err.kind === "server" ? 502 : 422, `META_${err.kind.toUpperCase()}`, friendlyGraphError(err));
        throw err;
      }
    }

    if (action === "templates") {
      await d.checkAccess(clinicId, false);
      const sec = await d.secrets(clinicId);
      if (!sec?.waba_id || !sec.access_token || sec.status !== "connected") return fail(409, "WA_NOT_CONNECTED");
      const list = await listApprovedTemplates(d.fetchImpl, sec.waba_id, sec.access_token);
      // Modelo com mídia no cabeçalho ou botão com variável não é suportado nesta versão: fica fora da lista.
      return ok({ templates: list.filter((t) => !t.hasMedia).map((t) => ({ name: t.name, language: t.language, category: t.category, body: t.body, variables: t.variables })) });
    }

    if (action === "send") {
      const leadId = str(i.lead_id, 40), requestId = str(i.request_id, 40);
      if (!leadId || !UUID.test(leadId) || !requestId || !UUID.test(requestId)) return fail(422, "bad_ids");
      await d.checkAccess(clinicId, false);
      let rows: PrepareRow[];
      if (i.kind === "template") {
        const t = (typeof i.template === "object" && i.template ? i.template : {}) as Record<string, unknown>;
        const name = str(t.name, 512), language = str(t.language, 20);
        const values = (typeof t.values === "object" && t.values ? t.values : {}) as Record<string, unknown>;
        if (!name || !language) return fail(422, "WA_BAD_TEMPLATE");
        const sec = await d.secrets(clinicId);
        if (!sec?.waba_id || !sec.access_token || sec.status !== "connected") return fail(409, "WA_NOT_CONNECTED");
        const found: WaTemplate | undefined = (await listApprovedTemplates(d.fetchImpl, sec.waba_id, sec.access_token, name)).find((x) => x.name === name && x.language === language);
        if (!found || found.hasMedia) return fail(409, "WA_TEMPLATE_NOT_APPROVED", "Este modelo não está aprovado nesta conta (ou tem mídia, que ainda não é suportada).");
        const clean: Record<string, string> = {};
        for (const v of found.variables) clean[v.key] = typeof values[v.key] === "string" ? (values[v.key] as string).trim() : "";
        if (found.variables.some((v) => clean[v.key] === "")) return fail(422, "WA_TEMPLATE_VALUES", "Preencha todas as variáveis do modelo.");
        rows = await d.prepare({ clinicId, leadId, requestId, kind: "template", parts: null,
          template: { name, language, variables: found.variables, values: clean, rendered: renderTemplate(found.body, clean) } });
      } else {
        const parts = splitText(str(i.text, 60000) ?? "");
        if (parts.length === 0) return fail(422, "WA_BAD_TEXT");
        if (parts.length > WA_MAX_PARTS) return fail(422, "WA_TEXT_TOO_LONG", "Texto grande demais para um envio só.");
        rows = await d.prepare({ clinicId, leadId, requestId, kind: "text", parts, template: null });
      }
      const results = await dispatch(rows.filter((r) => r.status === "pending").map((r) => r.outbox_id), d);
      return ok({ parts: rows.length, duplicate: rows.every((r) => r.duplicate), results });
    }

    if (action === "retry") {
      const mid = str(i.message_id, 40);
      if (!mid || !UUID.test(mid)) return fail(422, "bad_message_id");
      await d.checkAccess(clinicId, false);
      const outboxId = await d.retry(clinicId, mid);
      return ok({ results: await dispatch([outboxId], d) });
    }

    if (action === "flush") { // terminar envios que ficaram na fila (nunca enviados) por queda entre gravar e despachar
      await d.checkAccess(clinicId, false);
      return ok({ results: await dispatch(await d.pending(clinicId), d) });
    }
    return fail(422, "bad_action");
  } catch (e) {
    return mapError(e);
  }
}
