// vertexa-exame-justificativa — escreve a justificativa individual de cada exame do pedido, a partir da impressão clínica/hipóteses, queixa, peso e
// medidas do atendimento. verify_jwt=true.
// action "facts": só lê os dados do prontuário e o CID, sem escrever. data_text: «Dados usados» ajustados pela médica (até 3000 letras).
// Entrada: { patient_id, encounter_id?, action?, data_text?, template_ids: [uuid], extras?: [{key,title,requests,base}] } (1 a 15 somando os dois; extras = avulsos e laboratoriais, #3428). Sem encounter_id usa o atendimento mais recente do paciente.
// Saída: { mode:"demo"|"openai", encounter_date, facts:[{label,text}], items:[{template_id, justification, mode, notes}] }.
// Só LÊ (modelos e atendimento, com o JWT do usuário); não grava nada e não emite o pedido: quem emite é a RPC exam_request_issue, depois que o
// profissional revisa e edita. Só quem tem acesso clínico ao paciente chama (Recepção/Financeiro/Estoque não).
// Sem OPENAI_API_KEY = modo demonstração (justificativa base + dados registrados, sem inventar). Com chave, número que não esteja nos dados derruba a resposta da IA.
import { weightMap } from "../_shared/currentWeight.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { jsonResponse, preflight } from "../_shared/cors.ts";
import { supabaseUser } from "../_shared/supabaseUser.ts";
import { aiKey, UUID_RE } from "../_shared/clinical/caller.ts";
import { hasClinicalAccess } from "../_shared/docread/access.ts";
import { examContext, missingData, type EncounterFields } from "../_shared/exame/facts.ts";
import { lastValidatedWeight, type WeighingInput } from "../_shared/exame/weight.ts";
import { justifyAll, type AskModel } from "../_shared/exame/justify.ts";
import { openaiCid, openaiJustification } from "../_shared/exame/openai.ts";
import { parseExtras } from "../_shared/exame/extras.ts";
import { parseDataText } from "../_shared/exame/edited.ts";
import { suggestCids, type Diagnosis } from "../_shared/exame/cid.ts";
import type { ExamTemplateInput } from "../_shared/exame/types.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const MAX_TEMPLATES = 15;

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

/** Campo de texto «Diagnósticos» do prontuário (o fechamento grava um diagnóstico por linha). Hipóteses em texto livre ficam de fora. */
function diagnosisText(fields: Row): string[] {
  return Object.entries(fields).filter(([k]) => /(^|\.)diagnosticos?$/.test(k))
    .flatMap(([, v]) => String((typeof v === "string" ? v : v?.value) ?? "").split("\n")).map((t) => t.trim()).filter(Boolean);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
  const token = (req.headers.get("Authorization") ?? "").replace(/^bearer\s+/i, "").trim();
  const uid = token ? jwtSub(token) : null;
  if (!uid) return jsonResponse({ error: "unauthenticated" }, 401);
  const body = await (req.json().catch(() => null) as Promise<Row | null>);
  const patientId = String(body?.patient_id ?? "");
  const encounterId = body?.encounter_id == null || body.encounter_id === "" ? null : String(body.encounter_id);
  const ids: string[] = Array.isArray(body?.template_ids) ? [...new Set((body!.template_ids as unknown[]).map(String))] : [];
  const extras = parseExtras(body?.extras);
  const factsOnly = body?.action === "facts";
  const dataText = parseDataText(body?.data_text);
  if (!UUID_RE.test(patientId) || (encounterId && !UUID_RE.test(encounterId)) || !extras || dataText === null || (!factsOnly && ids.length + extras.length === 0) || ids.length + extras.length > MAX_TEMPLATES || ids.some((i) => !UUID_RE.test(i))) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }

  const user = supabaseUser(req);
  // leituras (RLS do usuário) junto com a checagem de acesso; nada delas é usado antes de o acesso clínico ser confirmado
  const tplP = user.from("exam_request_templates").select("id, title, requests, base_justification").in("id", ids);
  const patP = user.from("patients").select("id, goal, current_weight, height_cm, birth_date").eq("id", patientId).maybeSingle();
  let encQ = user.from("clinical_encounters").select("id, status, started_at, finalized_at, template_snapshot, final_fields").eq("patient_id", patientId).neq("status", "cancelado");
  encQ = encounterId ? encQ.eq("id", encounterId) : encQ.order("started_at", { ascending: false }).limit(1);
  const encP = encQ.maybeSingle();
  // pesagens (app e avaliações clínicas) para o peso do pedido: a última VALIDADA, não o peso de um atendimento antigo
  const wP = user.from("weight_logs").select("weight_kg, measured_at, source, review_status").eq("patient_id", patientId).order("measured_at", { ascending: false }).limit(60);
  const aP = user.from("body_assessments").select("weight, assessed_at").eq("patient_id", patientId).order("assessed_at", { ascending: false }).limit(30);
  const curP = user.rpc("patient_current_weights", { p_ids: [patientId] }).then((r) => r);
  for (const p of [tplP, patP, encP, wP, aP, curP]) Promise.resolve(p).catch(() => null);

  const mePromise = user.from("professionals")
    .select("id, clinic_id, profile:profiles!professionals_profile_id_fkey!inner ( auth_user_id )")
    .eq("profile.auth_user_id", uid)
    .then(({ data }) => (data ?? []).find((p: Row) => p.clinic_id) as Row | undefined);
  const chkPromise = user.rpc("vertexa_ai_can_access_patient", { p_patient: patientId }).then((r) => r);
  const me = await mePromise;
  if (!me) return jsonResponse({ error: "forbidden" }, 403);
  const [{ data: acc }, chk] = await Promise.all([user.rpc("fin_my_access", { p_clinic: me.clinic_id }), chkPromise]);
  const roles: string[] = ((acc?.roles ?? []) as Row[]).map((r) => String(r.role));
  if (!hasClinicalAccess(Boolean(acc?.is_admin), roles) || chk.error || chk.data !== true) return jsonResponse({ error: "sem_acesso" }, 403);

  const [{ data: tpls }, { data: pat }, { data: enc }, { data: wl }, { data: ba }] = await Promise.all([tplP, patP, encP, wP, aP]);
  if (!pat) return jsonResponse({ error: "sem_acesso" }, 403);
  if (encounterId && !enc) return jsonResponse({ error: "not_found" }, 404);
  const byId = new Map(((tpls ?? []) as Row[]).map((t) => [String(t.id), t]));
  const templates: ExamTemplateInput[] = ids.filter((i) => byId.has(i)).map((i) => {
    const t = byId.get(i)!;
    return { id: i, title: String(t.title), requests: String(t.requests), baseJustification: String(t.base_justification ?? "") };
  });
  if (templates.length !== ids.length) return jsonResponse({ error: "modelo_indisponivel" }, 404);

  // campos do atendimento: finalizado guarda final_fields; em andamento, clinical_records.fields (rascunho)
  let fields: Row = {};
  if (enc) {
    if (enc.status === "finalizado") fields = (enc.final_fields ?? {}) as Row;
    else {
      const { data: rec } = await user.from("clinical_records").select("fields").eq("encounter_id", enc.id).maybeSingle();
      fields = (rec?.fields ?? {}) as Row;
    }
  }
  const encFields: EncounterFields | null = enc
    ? { date: String(enc.finalized_at ?? enc.started_at ?? ""), sections: Array.isArray(enc.template_snapshot?.sections) ? enc.template_snapshot.sections : [], fields }
    : null;
  const weighings: WeighingInput[] = [
    ...((wl ?? []) as Row[]).filter((w) => w.review_status !== "rejected" && w.review_status !== "pending").map((w) => ({ date: String(w.measured_at ?? ""), weight: Number(w.weight_kg), source: String(w.source ?? "app") })),
    ...((ba ?? []) as Row[]).filter((a) => a.weight != null).map((a) => ({ date: String(a.assessed_at ?? ""), weight: Number(a.weight), source: "assessment" })),
  ].filter((w) => /^\d{4}-\d{2}-\d{2}/.test(w.date) && Number.isFinite(w.weight) && w.weight > 0);
  // diagnósticos e só as hipóteses marcadas "visível ao paciente": hipótese oculta não vai para a justificativa nem para o CID
  const { data: items_ } = enc
    ? await user.from("clinical_encounter_items").select("kind, text, cid, patient_visible").eq("encounter_id", enc.id).in("kind", ["diagnostico", "hipotese"]).order("position", { ascending: true })
    : { data: null };
  const shown = ((items_ ?? []) as Row[]).filter((h) => h.kind === "diagnostico" || h.patient_visible === true);
  const hyp = shown.filter((h) => h.kind === "hipotese");
  const cur = await curP;
  const ctx = examContext(encFields, {
    goal: pat.goal ?? null, currentWeight: pat.current_weight != null ? Number(pat.current_weight) : null, heightCm: pat.height_cm != null ? Number(pat.height_cm) : null, birthDate: pat.birth_date ?? null,
    validatedWeight: cur.error ? lastValidatedWeight(weighings) : weightMap(cur.data).get(patientId) ? { kg: weightMap(cur.data).get(patientId)!.kg, date: String(weightMap(cur.data).get(patientId)!.at ?? "").slice(0, 10) } : null,
  }, hyp.map((h) => String(h.text)));

  if (dataText !== undefined) ctx.custom = dataText;
  const key = factsOnly ? null : aiKey(); // «ver os dados» não chama a IA
  const ask: AskModel | null = key ? (system, userPrompt) => openaiJustification(key, system, userPrompt) : null;
  let diagnoses: Diagnosis[] = shown.map((h) => ({ text: String(h.text), cid: h.cid ? String(h.cid) : null }));
  if (!diagnoses.length) diagnoses = diagnosisText(fields).map((text) => ({ text }));
  const [items, cid] = await Promise.all([
    justifyAll(factsOnly ? [] : [...templates, ...extras], ctx, ask),
    suggestCids(diagnoses, async (codes) => {
      const { data } = await user.from("cid10_codes").select("code, label").in("code", codes);
      return new Map(((data ?? []) as Row[]).map((r) => [String(r.code), String(r.label)]));
    }, ask ? (system, userPrompt) => openaiCid(key!, system, userPrompt) : null),
  ]);
  return jsonResponse({
    mode: items.some((i) => i.mode === "openai") ? "openai" : "demo",
    encounter_date: ctx.encounterDate,
    facts: ctx.facts.map((f) => ({ label: f.label, text: f.text })),
    cid,
    missing: missingData(ctx, diagnoses.length > 0),
    items: items.map((i) => ({ template_id: i.templateId, justification: i.text, mode: i.mode, notes: i.notes })),
  });
});
