// whatsapp-webhook (verify_jwt=false) — recebe da Meta o que chega no WhatsApp da clínica (Quadro #2577).
// GET: verificação pelo Verify Token da clínica (errado = 403). POST: assinatura X-Hub-Signature-256 pelo App Secret da clínica dona do
// phone_number_id (desconhecido = descartado; sem segredo = 503), dedupe por wamid no banco, grava e responde rápido. Mídia: baixa depois da resposta.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import { handleWebhook, type IngestResult } from "../_shared/whatsapp/webhook.ts";
import { storeInboundMedia } from "../_shared/whatsapp/media.ts";
import { MEDIA_BUCKET } from "../_shared/whatsapp/media.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

Deno.serve(async (req: Request) => {
  const db = supabaseAdmin();
  const body = new Uint8Array(await req.arrayBuffer());
  const res = await handleWebhook(
    { method: req.method, url: req.url, signature: req.headers.get("x-hub-signature-256"), body },
    {
      verifyTokenOk: async (token) => {
        const { data, error } = await db.rpc("wa_server_verify_token_ok", { p_token: token });
        return !error && data === true;
      },
      anySecret: async () => {
        const { data, error } = await db.rpc("wa_server_any_secret");
        if (error) throw new Error("db");
        return data === true;
      },
      resolvePhone: async (pid) => {
        const { data, error } = await db.rpc("wa_server_resolve_phone", { p_phone_number_id: pid });
        if (error) throw new Error("db");
        if (!data) return null;
        return { clinicId: data.clinic_id as string, appSecret: (data.app_secret as string | null) ?? null, entitled: data.entitled === true };
      },
      ingest: async (e) => {
        const { data, error } = await db.rpc("wa_ingest_inbound", {
          p_phone_number_id: e.phoneNumberId, p_wamid: e.wamid, p_from: e.from, p_profile_name: e.profileName, p_type: e.type, p_body: e.body,
          p_media_id: e.mediaId, p_mime: e.mime, p_filename: e.filename, p_ts: e.ts.toISOString(),
        });
        if (error) throw new Error("db"); // 500 → a Meta reenvia; o wamid garante que não duplica
        return data as IngestResult;
      },
      ingestEcho: async (e) => {
        const { data, error } = await db.rpc("wa_ingest_echo", {
          p_phone_number_id: e.phoneNumberId, p_wamid: e.wamid, p_to: e.to, p_type: e.type, p_body: e.body,
          p_media_id: e.mediaId, p_mime: e.mime, p_filename: e.filename, p_ts: e.ts.toISOString(),
        });
        if (error) throw new Error("db");
        return data as IngestResult;
      },
      applyStatus: async (e) => {
        const { error } = await db.rpc("wa_apply_status", { p_phone_number_id: e.phoneNumberId, p_wamid: e.wamid, p_status: e.status, p_ts: e.ts.toISOString(), p_error: e.error });
        if (error) throw new Error("db");
      },
      afterIngest: (e, r) => {
        if (!r.media_pending || !e.mediaId || !r.clinic_id || !r.lead_id || !r.message_id) return;
        const job = storeInboundMedia(
          { messageId: r.message_id, clinicId: r.clinic_id, leadId: r.lead_id, mediaId: e.mediaId },
          {
            fetchImpl: fetch as never,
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
        );
        if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(job);
      },
    },
  ).catch(() => ({ status: 500, body: JSON.stringify({ error: "internal" }), contentType: "application/json" }));
  return new Response(res.body, { status: res.status, headers: { "Content-Type": res.contentType } });
});
