// Quadro #2569 — memed-prescriber: regra da função com dependências injetadas (testável sem Deno/Supabase/rede).
// Ações (POST JSON, verify_jwt=true; o usuário é quem as RPCs enxergam, pelo JWT repassado):
//   token    { patient_id }                      → { token, script_url, env, patient, workplace }   (cadastra/busca o prescritor na Memed)
//   register { patient_id, prescription }        → { document_id, duplicate, pdf }                   (evento prescricaoImpressa)
//   delete   { prescription_id }                 → { found, already? }                               (evento prescricaoExcluida)
//   pdf      { document_id }                     → { url }                                           (link curto do PDF guardado)
// As chaves da Memed (MEMED_API_KEY/MEMED_SECRET_KEY) só existem aqui; o navegador recebe apenas o token do prescritor.
import { confirmAndDownloadPdf, confirmAndDownloadPdfRetry, ensurePrescriber, MemedError } from "./client.ts";
import { boardAllowed, buildPrescriber, MEMED_URLS, type MemedConfig, type ProfessionalCtx } from "./prescriber.ts";
import { extractPrescriptionId, mapPrescription } from "./prescription.ts";

type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };
export interface IngestRow { sessionId: string; externalId: string; title: string; content: string; items: unknown[]; signedAt: string; pdfPath: string | null }
export interface MemedDeps {
  config: MemedConfig;
  fetch: typeof fetch;
  rpc: (fn: string, args: Record<string, unknown>) => Promise<RpcResult>;
  ingest: (row: IngestRow) => Promise<{ ok: true; documentId: string; duplicate: boolean } | { ok: false }>;
  storage: { upload: (path: string, bytes: Uint8Array) => Promise<boolean>; signedUrl: (path: string) => Promise<string | null> };
  documentPdfPath: (documentId: string) => Promise<string | null>;
  /** Linha do documento da Memed (para buscar o PDF depois, quando ele não veio na emissão). */
  documentRow?: (documentId: string) => Promise<{ clinicId: string; patientId: string; externalId: string } | null>;
  pdfRetryWaitMs?: number;
  now?: () => Date;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

/** Erro de RPC → resposta. 42501 = sem acesso; REGISTRY_REQUIRED também chega como 42501, mas com mensagem própria. */
function rpcFail(e: { code?: string; message?: string }): Response {
  const m = e.message ?? "";
  if (m.includes("REGISTRY_REQUIRED")) return json(422, { error: "registro_obrigatorio" });
  if (m.includes("PROVIDER_NOT_MEMED") || m.includes("PROVIDER_NOT_AVAILABLE")) return json(409, { error: "memed_desligada" });
  if (e.code === "42501" || m === "forbidden") return json(403, { error: "forbidden" });
  return json(400, { error: "invalid_request" });
}
const asObj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {});

function patientForMemed(p: Record<string, unknown>) {
  const birth = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(p.birth_date ?? ""));
  const sex = String(p.sex ?? "").trim().toLowerCase();
  return {
    idExterno: `vertexa-pac-${String(p.id)}`,
    nome: String(p.name ?? ""),
    ...(p.email ? { email: String(p.email) } : {}),
    ...(birth ? { data_nascimento: `${birth[3]}/${birth[2]}/${birth[1]}` } : {}),
    ...(/^(m|masc|male|homem)/.test(sex) ? { sexo: "Masculino" } : /^(f|fem|female|mulher)/.test(sex) ? { sexo: "Feminino" } : {}),
  };
}

async function loadContext(deps: MemedDeps, patientId: unknown): Promise<Response | { ctx: Record<string, unknown>; professional: ProfessionalCtx }> {
  if (typeof patientId !== "string" || !UUID.test(patientId)) return json(400, { error: "invalid_request" });
  const { data, error } = await deps.rpc("memed_prescriber_context", { p_patient: patientId });
  if (error) return rpcFail(error);
  const ctx = asObj(data);
  return { ctx, professional: asObj(ctx.professional) as unknown as ProfessionalCtx };
}

/** Prescritor pronto para a Memed (dados completos, conselho permitido, chaves configuradas) → token. */
async function prescriberToken(deps: MemedDeps, professional: ProfessionalCtx): Promise<Response | { token: string }> {
  const built = buildPrescriber(professional);
  if (!built.ok) return json(422, { error: "perfil_incompleto", missing: built.missing });
  if (!boardAllowed(built.attrs.board.board_code, deps.config.allowedBoards)) return json(422, { error: "conselho_nao_permitido", board: built.attrs.board.board_code });
  if (!deps.config.apiKey || !deps.config.secretKey) return json(503, { error: "memed_nao_configurado" });
  try {
    const r = await ensurePrescriber(deps.config, deps.fetch, built.attrs);
    if (r.status && r.status.toLowerCase() === "inativo") return json(422, { error: "prescritor_inativo" });
    return { token: r.token };
  } catch (e) {
    if (e instanceof MemedError) {
      if (e.code === "chave_invalida") return json(502, { error: "memed_chave_invalida" });
      if (e.code === "indisponivel") return json(502, { error: "memed_indisponivel" });
      return json(422, { error: "memed_recusou", detail: e.detail ?? "" });
    }
    throw e;
  }
}

/** PDF que não veio na emissão (a Memed ainda gerava): busca agora com o token de quem abre e guarda no caminho fixo do documento. */
async function fetchPdfLater(deps: MemedDeps, documentId: string): Promise<string | null> {
  const row = deps.documentRow ? await deps.documentRow(documentId) : null;
  if (!row || !/^[A-Za-z0-9_-]{1,60}$/.test(row.externalId)) return null;
  const path = `${row.clinicId}/${row.patientId}/${row.externalId}.pdf`;
  const stored = await deps.storage.signedUrl(path);
  if (stored) return stored;
  const c = await loadContext(deps, row.patientId);
  if (c instanceof Response) return null;
  const t = await prescriberToken(deps, c.professional);
  if (t instanceof Response) return null;
  const pdf = await confirmAndDownloadPdf(deps.config, deps.fetch, row.externalId, t.token);
  if (pdf.state !== "confirmed" || !pdf.pdf || !(await deps.storage.upload(path, pdf.pdf))) return null;
  return await deps.storage.signedUrl(path);
}

export async function handleMemed(req: Request, deps: MemedDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  if (!(req.headers.get("Authorization") ?? "").trim()) return json(401, { error: "unauthenticated" });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json(400, { error: "invalid_body" });

  if (body.action === "token") {
    const c = await loadContext(deps, body.patient_id);
    if (c instanceof Response) return c;
    const t = await prescriberToken(deps, c.professional);
    if (t instanceof Response) return t;
    const clinic = asObj(c.ctx.clinic);
    return json(200, {
      token: t.token, env: deps.config.env, script_url: MEMED_URLS[deps.config.env].script,
      patient: patientForMemed(asObj(c.ctx.patient)),
      workplace: { local_name: String(clinic.name ?? ""), ...(deps.config.cnes ? { cnes: deps.config.cnes } : {}) },
    });
  }

  if (body.action === "register") {
    const c = await loadContext(deps, body.patient_id);
    if (c instanceof Response) return c;
    const now = deps.now?.() ?? new Date();
    const mapped = mapPrescription(body.prescription, now);
    if (!mapped) return json(400, { error: "prescricao_invalida" });
    const t = await prescriberToken(deps, c.professional);
    if (t instanceof Response) return t;
    // 1) a prescrição tem que existir para ESSE prescritor (id forjado ou de outro prescritor não entra); 2) o PDF é baixado agora e guardado
    const pdf = await confirmAndDownloadPdfRetry(deps.config, deps.fetch, mapped.externalId, t.token, 3, deps.pdfRetryWaitMs ?? 2000);
    if (pdf.state === "denied") return json(422, { error: "prescricao_nao_confirmada" });
    const opened = await deps.rpc("doc_open_session", { p_clinic: String(asObj(c.ctx.clinic).id), p_patient: body.patient_id, p_type: mapped.docType, p_encounter: null, p_appointment: null });
    if (opened.error) return rpcFail(opened.error);
    const sessionId = String(asObj(opened.data).session_id ?? "");
    let pdfPath: string | null = null;
    if (pdf.state === "confirmed" && pdf.pdf) {
      const path = `${String(asObj(c.ctx.clinic).id)}/${String(body.patient_id)}/${mapped.externalId}.pdf`;
      if (await deps.storage.upload(path, pdf.pdf)) pdfPath = path;
    }
    const r = await deps.ingest({ sessionId, externalId: mapped.externalId, title: mapped.title, content: mapped.content, items: mapped.items, signedAt: mapped.signedAt, pdfPath });
    if (!r.ok) return json(422, { error: "registro_falhou" });
    return json(200, { document_id: r.documentId, duplicate: r.duplicate, doc_type: mapped.docType, pdf: pdfPath !== null });
  }

  if (body.action === "delete") {
    const id = extractPrescriptionId({ id: body.prescription_id });
    if (!id) return json(400, { error: "prescricao_invalida" });
    const { data, error } = await deps.rpc("memed_invalidate_prescription", { p_external_id: id, p_reason: "Prescrição excluída na Memed" });
    if (error) return rpcFail(error);
    return json(200, asObj(data));
  }

  if (body.action === "pdf") {
    if (typeof body.document_id !== "string" || !UUID.test(body.document_id)) return json(400, { error: "invalid_request" });
    const { data, error } = await deps.rpc("doc_get", { p_doc: body.document_id });
    if (error) return rpcFail(error);
    if (asObj(data).provider !== "memed") return json(404, { error: "sem_pdf" });
    const path = await deps.documentPdfPath(body.document_id);
    let url = path ? await deps.storage.signedUrl(path) : null;
    if (!url) url = await fetchPdfLater(deps, body.document_id);
    return url ? json(200, { url }) : json(404, { error: "sem_pdf" });
  }

  return json(400, { error: "unknown_action" });
}
