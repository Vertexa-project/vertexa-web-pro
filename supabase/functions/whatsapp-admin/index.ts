// whatsapp-admin (verify_jwt=true) — ações da tela do WhatsApp (Quadro #2577): conexão por coexistência (es_config/es_complete), conferir na Meta, listar modelos, enviar (fila idempotente),
// reenviar o que a Meta recusou, terminar fila e abrir mídia. Papel e plano são decididos pelo banco com o JWT da pessoa; segredos só aqui (service_role).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { corsHeaders, jsonResponse, preflight } from "../_shared/cors.ts";
import { requireUser } from "../_shared/clinical/caller.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import { DbError, handleAdmin, type MediaRef, type PrepareRow } from "../_shared/whatsapp/admin.ts";
import { MEDIA_BUCKET, SIGNED_URL_SECONDS } from "../_shared/whatsapp/media.ts";
import type { ClaimedRow, Secrets } from "../_shared/whatsapp/dispatch.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
  const auth = await requireUser(req);
  if (auth instanceof Response) return auth;
  const input = await req.json().catch(() => null);
  const user = auth.user;
  const db = supabaseAdmin();
  const wrap = (error: { message: string; hint?: string | null } | null) => new DbError(error?.hint || "db_error", error?.message);

  const res = await handleAdmin(input, {
    fetchImpl: fetch as never,
    // App do Vertexa na Meta (plataforma). Sem os 3, a conexão por coexistência fica desligada. O App ID não é segredo.
    esEnv: () => ({ appId: Deno.env.get("META_APP_ID") || "1140599082313568", appSecret: Deno.env.get("META_APP_SECRET") || null, configId: Deno.env.get("META_ES_CONFIG_ID") || null }),
    saveConnection: async (a) => {
      const { error } = await user.rpc("wa_save_connection", { p_clinic: a.clinicId, p_phone_number_id: a.phoneNumberId, p_waba_id: a.wabaId, p_app_secret: a.appSecret, p_access_token: a.accessToken });
      if (error) throw wrap(error);
    },
    checkAccess: async (clinicId, admin) => {
      const { error } = await user.rpc("wa_check_access", { p_clinic: clinicId, p_admin: admin });
      if (error) throw wrap(error);
    },
    secrets: async (clinicId) => {
      const { data, error } = await db.rpc("wa_server_secrets", { p_clinic: clinicId });
      if (error) throw wrap(error);
      return (data as Secrets | null) ?? null;
    },
    applyCheck: async (clinicId, ok, displayPhone, verifiedName, quality, err) => {
      const { error } = await db.rpc("wa_server_apply_check", { p_clinic: clinicId, p_ok: ok, p_display_phone: displayPhone, p_verified_name: verifiedName, p_quality: quality, p_error: err });
      if (error) throw wrap(error);
    },
    prepare: async (a) => {
      const { data, error } = await user.rpc("wa_send_prepare", { p_clinic: a.clinicId, p_lead: a.leadId, p_request: a.requestId, p_kind: a.kind, p_parts: a.parts, p_template: a.template });
      if (error) throw wrap(error);
      return data as PrepareRow[];
    },
    retry: async (clinicId, messageId) => {
      const { data, error } = await user.rpc("wa_outbox_retry", { p_clinic: clinicId, p_message: messageId });
      if (error) throw wrap(error);
      return data as string;
    },
    pending: async (clinicId) => {
      const { data, error } = await db.rpc("wa_outbox_pending", { p_clinic: clinicId });
      if (error) throw wrap(error);
      return (data as string[]) ?? [];
    },
    dispatch: {
      claim: async (id) => {
        const { data, error } = await db.rpc("wa_outbox_claim", { p_id: id });
        if (error) throw wrap(error);
        return (data as ClaimedRow | null) ?? null;
      },
      finish: async (id, outcome, wamid, err) => {
        const { error } = await db.rpc("wa_outbox_finish", { p_id: id, p_outcome: outcome, p_wamid: wamid, p_error: err });
        if (error) throw wrap(error);
      },
      secrets: async (clinicId) => {
        const { data } = await db.rpc("wa_server_secrets", { p_clinic: clinicId });
        return (data as Secrets | null) ?? null;
      },
    },
    mediaRef: async (messageId) => {
      const { data, error } = await user.rpc("wa_media_ref", { p_message: messageId });
      if (error) throw wrap(error);
      return data as MediaRef;
    },
    media: {
      token: async (clinicId) => {
        const { data } = await db.rpc("wa_server_secrets", { p_clinic: clinicId });
        return (data?.access_token as string | null) ?? null;
      },
      upload: async (path, bytes, mime) => {
        const { error } = await db.storage.from(MEDIA_BUCKET).upload(path, bytes, { contentType: mime, upsert: true });
        if (error) throw new Error("upload");
      },
      markStored: async (messageId, path, ok) => { await db.rpc("wa_server_media_stored", { p_message: messageId, p_path: path, p_ok: ok }); },
    },
    signedUrl: async (path) => {
      const { data, error } = await db.storage.from(MEDIA_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
      if (error || !data?.signedUrl) throw new Error("signed_url");
      return data.signedUrl;
    },
  });
  return new Response(JSON.stringify(res.body), { status: res.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
