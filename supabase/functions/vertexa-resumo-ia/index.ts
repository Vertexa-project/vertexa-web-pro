// vertexa-resumo-ia — Resumo por IA para a consulta (pré-consulta + exames) e para o retorno (consultas e anotações anteriores). verify_jwt=true.
// Entrada: { action:"generate", kind:"pre_consulta", patient_id, pre_consulta_id } | { action:"generate", kind:"retorno", patient_id }.
// Saída: { mode:"demo"|"openai", saved:{id,generated_at}, content, sources, reused? }.
// Só quem tem acesso clínico ao paciente gera (Recepção/Financeiro/Estoque não; a RLS e vertexa_ai_can_access_patient conferem).
// A função só LÊ dados do paciente com o JWT do usuário e grava o resumo pela RPC save_patient_ai_summary (service_role).
// Não grava dado clínico, não envia mensagem. Sem OPENAI_API_KEY = modo demonstração (monta dos dados reais, sem inventar nada).
import { weightMap } from "../_shared/currentWeight.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { extractText, getDocumentProxy } from "npm:unpdf@1.9.1";
import { jsonResponse, preflight } from "../_shared/cors.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import { supabaseUser } from "../_shared/supabaseUser.ts";
import { aiKey, UUID_RE } from "../_shared/clinical/caller.ts";
import { hasClinicalAccess, MAX_FILE_BYTES, sniffMime } from "../_shared/docread/access.ts";
import { buildDemoSummary } from "../_shared/resumo/demo.ts";
import {
  preConsultaFacts, retornoFacts, type DocInput, type EncounterInput, type ExamFile, type OrderInput, type PatientBasics, type WeightInput,
} from "../_shared/resumo/facts.ts";
import { openaiSummary, summaryModel } from "../_shared/resumo/openai.ts";
import { buildSystemPrompt, buildUserPrompt } from "../_shared/resumo/prompt.ts";
import type { FactSet, SummaryContent } from "../_shared/resumo/types.ts";
import { lastRejects, validateSummary } from "../_shared/resumo/validate.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const BUCKET = "patient-documents";
const MAX_PAGES = 10;
const MAX_FILES = 4;
const REUSE_MS = 10_000; // clique duplo: devolve o que acabou de ser gerado, sem pagar a IA duas vezes

async function pdfPages(bytes: Uint8Array): Promise<string[] | null> {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = (Array.isArray(text) ? text : [String(text)]).slice(0, MAX_PAGES);
    return pages.some((p) => p.trim()) ? pages : null;
  } catch (_e) {
    return null;
  }
}

const basicsOf = (p: Row | null): PatientBasics => ({
  goal: p?.goal ?? null, currentWeight: p?.current_weight != null ? Number(p.current_weight) : null,
  targetWeight: p?.target_weight != null ? Number(p.target_weight) : null, heightCm: p?.height_cm != null ? Number(p.height_cm) : null,
});

/** verify_jwt=true: o gateway já validou a assinatura; aqui só lemos o `sub` (economiza uma ida ao Auth). */
function jwtSub(token: string): string | null {
  try {
    const part = token.split(".")[1] ?? "";
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const p = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "=")));
    return p?.role === "authenticated" && typeof p.sub === "string" ? p.sub : null;
  } catch (_e) {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);

  const token = (req.headers.get("Authorization") ?? "").replace(/^bearer\s+/i, "").trim();
  if (!token) return jsonResponse({ error: "unauthenticated" }, 401);
  const user = supabaseUser(req);
  const body = await (req.json().catch(() => null) as Promise<Row | null>);
  const uid = jwtSub(token);
  if (!uid) return jsonResponse({ error: "unauthenticated" }, 401);
  if (!body || body.action !== "generate") return jsonResponse({ error: "invalid_request" }, 400);
  const kind = body.kind;
  const patientId = String(body.patient_id ?? "");
  const preId = kind === "pre_consulta" ? String(body.pre_consulta_id ?? "") : null;
  if ((kind !== "pre_consulta" && kind !== "retorno") || !UUID_RE.test(patientId) || (kind === "pre_consulta" && !UUID_RE.test(preId ?? ""))) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }

  // Desempenho: as leituras do paciente saem junto com a checagem de acesso (RLS do usuário em todas);
  // nada delas é usado nem devolvido antes de o acesso clínico ser confirmado.
  const admin = supabaseAdmin();
  let lastQ = admin.from("patient_ai_summaries").select("id, mode, content, sources, generated_at").eq("patient_id", patientId).eq("kind", kind);
  lastQ = preId ? lastQ.eq("pre_consulta_id", preId) : lastQ.is("pre_consulta_id", null);
  const lastP = lastQ.maybeSingle();
  const patP = user.from("patients").select("id, goal, current_weight, target_weight, height_cm").eq("id", patientId).maybeSingle();
  const curP = user.rpc("patient_current_weights", { p_ids: [patientId] }).then((r) => r);
  const preP = kind === "pre_consulta"
    ? Promise.all([
      user.from("pre_consultas").select("id, status, questions, answers, sent_at, answered_at, area_escolhida").eq("id", preId).eq("patient_id", patientId).maybeSingle(),
      user.from("pre_consulta_files").select("document_id, created_at, doc:patient_documents ( exam_name, file_path, mime_type )").eq("pre_consulta_id", preId).order("created_at", { ascending: true }).limit(MAX_FILES),
    ])
    : null;
  const retP = kind === "retorno"
    ? Promise.all([
      user.from("clinical_encounters").select("id, finalized_at, template_snapshot, final_fields")
        .eq("patient_id", patientId).eq("status", "finalizado").eq("is_demo", false).not("finalized_at", "is", null)
        .order("finalized_at", { ascending: false }).limit(3),
      user.from("exam_orders").select("id, title, created_at, items:exam_order_items ( name, status )").eq("patient_id", patientId).order("created_at", { ascending: false }).limit(3),
      user.from("weight_logs").select("weight_kg, measured_at").eq("patient_id", patientId).in("review_status", ["ok", "approved"]).order("measured_at", { ascending: false }).limit(12),
    ])
    : null;
  // Evita aviso de promessa rejeitada sem dono quando a checagem recusa antes.
  for (const p of [lastP, patP, preP, retP]) if (p) Promise.resolve(p).catch(() => null);

  // ---- quem chama e se pode ver dado clínico deste paciente (tudo em paralelo)
  const mePromise = user.from("professionals")
    .select("id, clinic_id, profile_id, profile:profiles!professionals_profile_id_fkey!inner ( auth_user_id )")
    .eq("profile.auth_user_id", uid)
    .then(({ data }) => (data ?? []).find((p: Row) => p.clinic_id) as Row | undefined);
  const chkPromise = user.rpc("vertexa_ai_can_access_patient", { p_patient: patientId }).then((r) => r);
  const me = await mePromise;
  if (!me) return jsonResponse({ error: "forbidden" }, 403);
  const [{ data: acc }, chk] = await Promise.all([user.rpc("fin_my_access", { p_clinic: me.clinic_id }), chkPromise]);
  const roles: string[] = ((acc?.roles ?? []) as Row[]).map((r) => String(r.role));
  if (!hasClinicalAccess(Boolean(acc?.is_admin), roles) || chk.error || chk.data !== true) return jsonResponse({ error: "sem_acesso" }, 403);

  // Clique duplo / reenvio rápido: reaproveita o resumo recém-gerado.
  {
    const { data: last } = await lastP;
    if (last && Date.now() - new Date(String(last.generated_at)).getTime() < REUSE_MS) {
      return jsonResponse({ mode: last.mode, saved: { id: last.id, generated_at: last.generated_at }, content: last.content, sources: last.sources, reused: true });
    }
  }

  // ---- dados do paciente (RLS do usuário)
  const { data: pat } = await patP;
  if (!pat) return jsonResponse({ error: "sem_acesso" }, 403);
  const basics = basicsOf(pat as Row);
  const cur = await curP;
  if (!cur.error) basics.currentWeight = weightMap(cur.data).get(patientId)?.kg ?? null;
  let set: FactSet;

  if (kind === "pre_consulta") {
    const [{ data: pc }, { data: fileRows }] = await preP!;
    if (!pc) return jsonResponse({ error: "not_found" }, 404);
    const files: ExamFile[] = await Promise.all(((fileRows ?? []) as Row[]).filter((f) => f.doc).map(async (f): Promise<ExamFile> => {
      const path = String(f.doc.file_path);
      const base = { id: String(f.document_id), title: f.doc.exam_name?.trim() || "Exame sem nome" };
      if (!new RegExp(`^${patientId}/[A-Za-z0-9._/-]{1,200}$`).test(path)) return { ...base, isImage: false, pages: null };
      const { data: blob } = await user.storage.from(BUCKET).download(path);
      if (!blob) return { ...base, isImage: false, pages: null };
      if (blob.size > MAX_FILE_BYTES) return { ...base, isImage: false, pages: null, tooBig: true };
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const mime = sniffMime(bytes);
      if (!mime) return { ...base, isImage: false, pages: null };
      if (mime !== "application/pdf") return { ...base, isImage: true, pages: null };
      return { ...base, isImage: false, pages: await pdfPages(bytes) };
    }));
    const questions = Array.isArray(pc.questions) ? (pc.questions as Row[]).map((q) => ({ id: String(q.id), label: String(q.label ?? ""), ...(typeof q.section === "string" && q.section ? { section: q.section } : {}) })) : [];
    const answers = (pc.answers && typeof pc.answers === "object" ? pc.answers : {}) as Record<string, string>;
    set = preConsultaFacts(basics, { id: String(pc.id), sentAt: pc.sent_at, answeredAt: pc.answered_at, questions, answers, area: typeof pc.area_escolhida === "string" ? pc.area_escolhida : null }, files);
    if (set.facts.length === 0 || (set.facts.length === 1 && set.facts[0]?.sourceId === "ficha")) {
      return jsonResponse({ error: "sem_dados" }, 422);
    }
  } else {
    const [{ data: encs }, { data: orders }, { data: wts }] = await retP!;
    const encounters: EncounterInput[] = ((encs ?? []) as Row[]).map((e) => ({
      id: String(e.id), finalizedAt: String(e.finalized_at), sections: Array.isArray(e.template_snapshot?.sections) ? e.template_snapshot.sections : [], fields: (e.final_fields ?? {}) as Row,
    }));
    if (encounters.length === 0) return jsonResponse({ error: "sem_dados" }, 422);
    const encIds = encounters.map((e) => e.id);
    const { data: docRows } = await user.from("clinical_documents").select("id, encounter_id, doc_type, title, signed_at, items").eq("patient_id", patientId).in("encounter_id", encIds).limit(40);
    const docIds = ((docRows ?? []) as Row[]).map((d) => String(d.id));
    const { data: marks } = docIds.length ? await user.from("clinical_document_marks").select("document_id").in("document_id", docIds).eq("kind", "invalidated") : { data: [] as Row[] };
    const invalid = new Set(((marks ?? []) as Row[]).map((m) => String(m.document_id)));
    const docs: DocInput[] = ((docRows ?? []) as Row[]).filter((d) => !invalid.has(String(d.id))).map((d) => ({
      id: String(d.id), encounterId: d.encounter_id ?? null, docType: String(d.doc_type), title: String(d.title ?? ""), signedAt: d.signed_at ?? null,
      items: Array.isArray(d.items) ? (d.items as Row[]).map((i) => (typeof i === "string" ? i : String(i?.name ?? i?.title ?? i?.text ?? ""))).filter(Boolean) : [],
    }));
    const orderInputs: OrderInput[] = ((orders ?? []) as Row[]).map((o) => ({ id: String(o.id), title: o.title ?? null, createdAt: String(o.created_at), items: ((o.items ?? []) as Row[]).map((i) => ({ name: String(i.name), status: String(i.status) })) }));
    const weights: WeightInput[] = ((wts ?? []) as Row[]).map((w) => ({ kg: Number(w.weight_kg), at: String(w.measured_at) }));
    set = retornoFacts(basics, encounters, docs, orderInputs, weights);
  }

  // ---- gerar: OpenAI se houver chave; senão (ou se a IA falhar) o resumo por regras, sempre com o selo certo
  const key = aiKey();
  let mode: "demo" | "openai" = "demo";
  let content: SummaryContent | null = null;
  const model = summaryModel();
  if (key) {
    for (let attempt = 0; attempt < 2 && !content; attempt++) {
      try {
        content = validateSummary(await openaiSummary(key, buildSystemPrompt(set.kind), buildUserPrompt(set)), set);
        if (!content) console.warn("resumo_ia_rejeitado", JSON.stringify({ attempt, motivos: lastRejects }));
      } catch (e) {
        console.warn("resumo_ia_falha", String((e as Error)?.message ?? e).slice(0, 120));
        break; // falha do provedor não se repete
      }
    }
    if (content) mode = "openai";
  }
  if (!content) {
    content = buildDemoSummary(set);
    if (key) content.notes = [...content.notes, "A IA não respondeu agora; montei o resumo pelas regras básicas, só com o que está registrado."];
  }

  const { data: saved, error } = await admin.rpc("save_patient_ai_summary", {
    p_patient: patientId, p_kind: kind, p_pre_consulta: preId, p_profile: me.profile_id, p_mode: mode, p_model: mode === "openai" ? model : null,
    p_content: content, p_sources: set.sources,
  });
  if (error) return jsonResponse({ error: "save_failed" }, 500);
  return jsonResponse({ mode, saved, content, sources: set.sources });
});
