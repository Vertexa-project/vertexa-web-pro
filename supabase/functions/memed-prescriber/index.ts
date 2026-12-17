// memed-prescriber — Quadro #2569: prescrição digital da Memed dentro do Vertexa. verify_jwt=true.
// Secrets: MEMED_API_KEY, MEMED_SECRET_KEY, MEMED_ENV (homologacao|producao; vazio = homologacao), opcionais MEMED_CNES e MEMED_ALLOWED_BOARDS (ex.: CRM,CRN).
// Regra e ações em ../_shared/memed/handler.ts. Aqui só a fiação: RPCs com o JWT do usuário e gravação pela service_role (doc_ingest_signed).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { handleMemed } from "../_shared/memed/handler.ts";
import { readConfig } from "../_shared/memed/prescriber.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import { supabaseUser } from "../_shared/supabaseUser.ts";

const BUCKET = "memed-prescriptions";

Deno.serve((req: Request) => {
  const admin = supabaseAdmin();
  const user = supabaseUser(req);
  return handleMemed(req, {
    config: readConfig((k) => Deno.env.get(k)),
    fetch,
    rpc: async (fn, args) => {
      const { data, error } = await user.rpc(fn, args);
      return { data, error: error ? { code: error.code, message: error.message } : null };
    },
    ingest: async (row) => {
      const { data, error } = await admin.rpc("doc_ingest_signed", {
        p_session: row.sessionId, p_provider: "memed", p_external_id: row.externalId, p_title: row.title, p_content: row.content, p_items: row.items,
        p_signed_at: row.signedAt, p_sncr: null, p_pdf_path: row.pdfPath, p_patient_extra: {},
      });
      if (error || !data) return { ok: false };
      const r = data as { document_id: string; duplicate: boolean };
      return { ok: true, documentId: r.document_id, duplicate: r.duplicate };
    },
    storage: {
      upload: async (path, bytes) => !(await admin.storage.from(BUCKET).upload(path, bytes, { contentType: "application/pdf", upsert: true })).error,
      signedUrl: async (path) => (await admin.storage.from(BUCKET).createSignedUrl(path, 120)).data?.signedUrl ?? null,
    },
    documentRow: async (id) => {
      const { data } = await admin.from("clinical_documents").select("clinic_id, patient_id, external_id").eq("id", id).eq("provider", "memed").maybeSingle();
      const d = data as { clinic_id: string; patient_id: string; external_id: string | null } | null;
      return d && d.external_id ? { clinicId: d.clinic_id, patientId: d.patient_id, externalId: d.external_id } : null;
    },
    documentPdfPath: async (id) => {
      const { data } = await admin.from("clinical_documents").select("provider_pdf_path").eq("id", id).eq("provider", "memed").maybeSingle();
      return (data as { provider_pdf_path?: string | null } | null)?.provider_pdf_path ?? null;
    },
  });
});
