// vertexa-ai — Vertexa IA (painel lateral). verify_jwt=true.
// Entrada: { action:"ask", message, screen:{screen,patientId,tab}, awaiting? } | { action:"resolve", request_id, decision:"usado"|"descartado" }.
// Saída (ask): { mode:"demo"|"openai", reply, needs, request_id|null }. Tudo nasce RASCUNHO: esta função NÃO grava dado
// clínico, NÃO envia mensagem, NÃO marca pagamento. Só lê (RLS do usuário) e registra o rastro (quem pediu/decidiu).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { jsonResponse, preflight } from "../_shared/cors.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import { aiKey, UUID_RE } from "../_shared/clinical/caller.ts";
import { supabaseUser } from "../_shared/supabaseUser.ts";
import { cleanMessage, hasClinicalAccess } from "../_shared/vertexa/access.ts";
import {
  affirmsSituation, asksClinicTask, buildHojeFacts, buildPatientFacts, citesOtherPatient, factsForOnePatient, factsWithoutRepeat, findPatientByName, namesSeveralPatients, patientsNamed, sanitizeScreen,
  type RawAppointment, type RawPatient,
} from "../_shared/vertexa/context.ts";
import { agendaPeriod } from "../_shared/vertexa/agendaPeriod.ts";
import { buildDemoReply } from "../_shared/vertexa/demo.ts";
import { asksAboutReturn, continuesDraft, continuesReturn, detectIntent, systemList } from "../_shared/vertexa/intent.ts";
import { missingRecords } from "../_shared/vertexa/missing.ts";
import { openaiReply, toAiReply, toDraftReply } from "../_shared/vertexa/openai.ts";
import { buildSystemPrompt, buildUserPrompt } from "../_shared/vertexa/prompt.ts";
import { withCleanSources } from "../_shared/vertexa/sources.ts";
import { ONE_PATIENT_ONLY, replyText, SAFE_FALLBACK, validateReply } from "../_shared/vertexa/validate.ts";
import type { AiReply, Fact } from "../_shared/vertexa/types.ts";
import { weightMap } from "../_shared/currentWeight.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- linhas do PostgREST sem tipo gerado

const PATIENT_SELECT = `id, goal, current_weight, target_weight, height_cm,
  profile:profiles ( full_name, status ),
  adherence_snapshots ( status, weekly_completion_rate, risk_factors, calculated_at ),
  activity_events ( type, created_at ),
  workouts:activity_events ( created_at ),
  weight_logs ( weight_kg, measured_at, review_status ),
  progress_photos ( taken_at )`;

// Só a linha mais nova de cada histórico: a tela usa a última data, e ler tudo de todos os pacientes custava tempo (D291).
// deno-lint-ignore no-explicit-any
const latestOnly = (q: any) => q // eslint-disable-line @typescript-eslint/no-explicit-any -- construtor do PostgREST sem tipo gerado
  .eq("workouts.type", "workout_checked")
  .order("calculated_at", { referencedTable: "adherence_snapshots", ascending: false }).limit(1, { referencedTable: "adherence_snapshots" })
  .order("created_at", { referencedTable: "activity_events", ascending: false }).limit(1, { referencedTable: "activity_events" })
  .order("created_at", { referencedTable: "workouts", ascending: false }).limit(1, { referencedTable: "workouts" })
  .order("measured_at", { referencedTable: "weight_logs", ascending: false }).limit(10, { referencedTable: "weight_logs" })
  .order("taken_at", { referencedTable: "progress_photos", ascending: false }).limit(1, { referencedTable: "progress_photos" });

/** Dono do token, só para adiantar a leitura do perfil; quem valida a sessão é o getUser, antes de qualquer resposta. */
function tokenSub(token: string): string | null {
  try {
    const p = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof p.sub === "string" && UUID_RE.test(p.sub) ? p.sub : null;
  } catch {
    return null;
  }
}

/** Tempo total para o modelo responder, somando as tentativas. */
const MODEL_BUDGET_MS = 9000;

const desc = (a: string | null, b: string | null) => (b ?? "").localeCompare(a ?? "");

function toRawPatient(r: Row): RawPatient | null {
  // Mesma regra do app (isRemovedPatientProfile): inativo ou anonimizado não é paciente ativo.
  if (r.profile?.status === "inactive" || r.profile?.full_name === "Paciente removido") return null;
  const snaps = [...(r.adherence_snapshots ?? [])].sort((a: Row, b: Row) => desc(a.calculated_at, b.calculated_at));
  const ev: Row[] = r.activity_events ?? [];
  const latest = (xs: string[]) => [...xs].sort((a, b) => desc(a, b))[0] ?? null;
  return {
    id: r.id,
    name: r.profile?.full_name ?? null,
    goal: r.goal ?? null,
    heightCm: r.height_cm ?? null,
    currentWeight: r.current_weight ?? null,
    targetWeight: r.target_weight ?? null,
    status: snaps[0]?.status ?? null,
    rate: snaps[0]?.weekly_completion_rate ?? null,
    riskFactors: Array.isArray(snaps[0]?.risk_factors) ? snaps[0].risk_factors.map(String) : [],
    lastWeightAt: latest((r.weight_logs ?? []).map((w: Row) => w.measured_at)),
    lastPhotoAt: latest((r.progress_photos ?? []).map((p: Row) => p.taken_at)),
    lastWorkoutAt: latest((r.workouts ?? []).map((e: Row) => e.created_at)),
    lastActivityAt: latest(ev.map((e) => e.created_at)),
    weights: (r.weight_logs ?? []).map((w: Row) => ({ kg: Number(w.weight_kg), at: w.measured_at, review: w.review_status ?? null })),
  };
}

const toAppt = (a: Row): RawAppointment => ({
  id: a.id, title: a.title, startsAt: a.starts_at, patientId: a.patient_id ?? null,
  patientName: a.patient?.profile?.full_name ?? null, type: a.type ?? null, missed: a.situation === "faltou",
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);

  // Desempenho: uma validação de sessão só (antes eram duas) e consultas independentes em paralelo.
  const token = (req.headers.get("Authorization") ?? "").replace(/^bearer\s+/i, "").trim();
  if (!token) return jsonResponse({ error: "unauthenticated" }, 401);
  const user = supabaseUser(req);
  const sub = tokenSub(token);
  if (!sub) return jsonResponse({ error: "unauthenticated" }, 401);
  // Perfil + vínculo numa ida só (D66), junto da validação da sessão (D291). RLS: só enxerga o que é dele.
  const [{ data: u }, body, { data: pros }] = await Promise.all([
    user.auth.getUser(token),
    req.json().catch(() => null) as Promise<Row | null>,
    user.from("professionals")
      .select("id, clinic_id, type, profile_id, profile:profiles!professionals_profile_id_fkey!inner ( auth_user_id )")
      .eq("profile.auth_user_id", sub),
  ]);
  if (!u.user?.id || u.user.id !== sub) return jsonResponse({ error: "unauthenticated" }, 401);
  if (!body) return jsonResponse({ error: "invalid_body" }, 400);

  // ---- identidade e clínica do chamador
  const me = (pros ?? []).find((p: Row) => p.clinic_id) as Row | undefined;
  const prof = me ? { id: me.profile_id as string } : null;
  if (!prof) return jsonResponse({ error: "forbidden" }, 403);
  if (!me) return jsonResponse({ error: "forbidden" }, 403);
  const clinicId = me.clinic_id as string;

  const admin = supabaseAdmin();

  // ---- decisão do profissional sobre um rascunho (rastro de quem aprovou)
  if (body.action === "resolve") {
    const rid = String(body.request_id ?? "");
    const decision = body.decision === "usado" || body.decision === "descartado" ? body.decision : null;
    if (!UUID_RE.test(rid) || !decision) return jsonResponse({ error: "invalid_request" }, 400);
    const { data: orig } = await admin.from("vertexa_ai_events").select("id, clinic_id, profile_id, patient_id, screen, mode, draft_kind")
      .eq("id", rid).eq("kind", "pedido").maybeSingle();
    if (!orig || orig.clinic_id !== clinicId || orig.profile_id !== prof.id) return jsonResponse({ error: "forbidden" }, 403);
    const { error } = await admin.from("vertexa_ai_events").insert({
      clinic_id: clinicId, profile_id: prof.id, kind: decision === "usado" ? "rascunho_usado" : "rascunho_descartado",
      parent_id: orig.id, patient_id: orig.patient_id, screen: orig.screen, mode: orig.mode, draft_kind: orig.draft_kind,
    });
    return jsonResponse({ ok: !error, traced: !error });
  }

  // ---- pedido
  const message = cleanMessage(body.message);
  if (!message) return jsonResponse({ error: "invalid_message" }, 400);
  const screen = sanitizeScreen(body.screen);
  const now = Date.now();

  const continued = continuesReturn(message, body.awaiting);
  const draftFor = continuesDraft(message, body.awaiting);
  const asked = continued ? "resumo_retorno" : detectIntent(message);

  const accessTo = (id: string) => user.rpc("vertexa_ai_can_access_patient", { p_patient: id });
  const nextOf = (id: string) => user.from("appointments").select("id, title, starts_at, patient_id, type")
    .eq("patient_id", id).neq("status", "desmarcado").gte("starts_at", new Date(now).toISOString()).order("starts_at", { ascending: true }).limit(1);
  const weightsOf = (ids: string[]) => user.rpc("patient_current_weights", { p_ids: ids });
  // deno-lint-ignore no-explicit-any
  const applyWeights = (list: RawPatient[], res: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any -- retorno do RPC sem tipo gerado
    if (!res || res.error) return;
    const byId = weightMap(res.data);
    for (const p of list) p.dbWeight = byId.get(p.id) ?? null;
  };

  // paciente em foco: o da ficha aberta ou o citado pelo nome (entre os que a RLS já mostrou)
  let namedInMessage = false;
  let focusId = screen.screen === "paciente" ? screen.patientId : null;
  // A agenda lida é a do dia pedido, nunca a de hoje no lugar de outra (D293). Dia que não existe: null.
  const period = asked === "agenda_hoje" ? agendaPeriod(message, now) : agendaPeriod("", now);
  const { from, to, label: when, range } = period ?? agendaPeriod("", now)!;
  const access = user.rpc("fin_my_access", { p_clinic: clinicId });
  // Resumo do retorno na ficha aberta precisa só daquele paciente: tudo numa ida (D291).
  const single = Boolean(focusId) && asked === "resumo_retorno" && !asksAboutReturn(message);
  let clinical = false;
  let appts: RawAppointment[] = [];
  let patients: RawPatient[] = [];
  // deno-lint-ignore no-explicit-any
  let chk: any = null, nx: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any -- respostas do PostgREST sem tipo gerado
  // deno-lint-ignore no-explicit-any
  const canSee = (acc: any) => hasClinicalAccess(Boolean(acc?.is_admin), ((acc?.roles ?? []) as Row[]).map((r) => String(r.role))); // eslint-disable-line @typescript-eslint/no-explicit-any -- retorno do RPC sem tipo gerado
  if (single && focusId) {
    const [acc, one, wr, c, n] = await Promise.all([
      access, latestOnly(user.from("patients").select(PATIENT_SELECT).eq("id", focusId)), weightsOf([focusId]), accessTo(focusId), nextOf(focusId),
    ]);
    clinical = canSee(acc.data);
    if (clinical) {
      patients = ((one.data ?? []) as Row[]).map(toRawPatient).filter((p): p is RawPatient => p !== null);
      applyWeights(patients, wr);
      chk = c;
      nx = n;
    }
  } else {
    // Consultas independentes em paralelo; a lista de pacientes só é usada se o papel tiver acesso clínico.
    const [acc, { data: apptRows }, { data: patientRows }] = await Promise.all([
      access,
      user.from("appointments")
        .select("id, title, starts_at, patient_id, type, situation, patient:patients ( profile:profiles ( full_name ) )")
        .eq("clinic_id", clinicId).neq("status", "desmarcado").gte("starts_at", from).lt("starts_at", to).order("starts_at", { ascending: true }).limit(500),
      latestOnly(user.from("patients").select(PATIENT_SELECT)).order("start_date", { ascending: false }).limit(500),
    ]);
    clinical = canSee(acc.data);
    appts = ((apptRows ?? []) as Row[]).map(toAppt);
    if (clinical) {
      patients = ((patientRows ?? []) as Row[]).map(toRawPatient).filter((p): p is RawPatient => p !== null);
      const named = findPatientByName(message, patients.map((p) => ({ id: p.id, name: p.name })));
      namedInMessage = named !== null;
      if (!focusId) focusId = named;
      // O peso só entra nos dados do paciente em foco; as listas do dia não usam.
      if (focusId) {
        const one = patients.filter((p) => p.id === focusId);
        const [c, n, wr] = await Promise.all([accessTo(focusId), nextOf(focusId), weightsOf([focusId])]);
        chk = c;
        nx = n;
        applyWeights(one, wr);
      }
    }
  }

  // "Mariana Teste" depois de um rascunho sem destinatário refaz o rascunho para ela.
  const intent = draftFor && focusId ? "rascunho_mensagem" : asked;
  const request = draftFor && focusId ? `Rascunhe uma mensagem para ${message}` : message;
  let facts: Fact[] = buildHojeFacts(patients, appts, now, clinical, when, range);
  let patientFacts: Fact[] | null = null;
  let patientDenied = false;
  if (focusId) {
    const allowed = clinical && Boolean(chk) && !chk.error && chk.data === true;
    const raw = allowed ? patients.find((p) => p.id === focusId) : undefined;
    const next = (nx?.data ?? null) as Row[] | null;
    if (!raw) patientDenied = true;
    else {
      patientFacts = buildPatientFacts(raw, next?.[0] ? toAppt(next[0] as Row) : null, now);
      facts = [...facts, ...patientFacts];
    }
  }

  const focus = patientFacts ? focusId : null;
  let onePatient = intent === "rascunho_mensagem" || intent === "resumo_retorno";
  if (onePatient) facts = factsForOnePatient(facts, focus);
  else if (intent === "sem_registrar") facts = factsWithoutRepeat(facts);

  const key = aiKey();
  const mode = key ? "openai" : "demo";
  let reply: AiReply;
  let needs: "resumo_retorno" | "rascunho_mensagem" | null = null;
  // Resumo do retorno é dado do sistema: sai na hora, sempre com as mesmas linhas, sem passar pelo modelo (D290).
  const systemSummary = intent === "resumo_retorno" && clinical && Boolean(patientFacts) && !asksAboutReturn(message);
  // Agenda é dado do sistema para qualquer papel e em qualquer tela; só a pergunta sobre um paciente citado segue para o modelo.
  const agendaList = intent === "agenda_hoje" && !namedInMessage && systemList(message, intent);
  if (agendaList) {
    reply = period
      ? buildDemoReply({ intent, screen, facts, patientFacts: null, patientDenied: false, clinical, when })
      : { ...SAFE_FALLBACK, text: "Não encontrei esse dia no calendário. Escreva a data de novo ou abra a Agenda.", actions: [{ label: "Abrir Agenda", to: "/agenda" }] };
  } else if (intent === "sem_registrar" && clinical && !focusId) {
    // Lista é dado do sistema, nunca do modelo (achado D281).
    const list = missingRecords(patients, now);
    facts = list.facts;
    reply = list.reply;
  } else if (systemSummary || (clinical && !patientFacts && !patientDenied && systemList(message, intent))) {
    reply = buildDemoReply({ intent, screen, facts, patientFacts, patientDenied, clinical });
  } else if (intent === "resumo_retorno" && clinical && !focusId && !namesSeveralPatients(message, patients)) {
    // Resumo sem paciente não tem o que resumir: pede o nome (achado D279) e a próxima mensagem completa o pedido.
    needs = "resumo_retorno";
    reply = buildDemoReply({ intent, screen, facts, patientFacts, patientDenied, clinical });
    const same = patientsNamed(message, patients).length;
    if (same > 1) reply = { ...reply, text: "Há mais de um paciente com esse nome. Escreva o nome e o sobrenome, ou abra a ficha dele." };
    else if (continued) reply = { ...reply, text: "Não achei um paciente com esse nome. Escreva o nome e o sobrenome, ou abra a ficha dele." };
  } else if (!key) {
    reply = buildDemoReply({ intent, screen, facts, patientFacts, patientDenied, clinical });
  } else if (["pagamento", "diagnostico", "financeiro", "treino"].includes(intent) || (!clinical && intent !== "agenda_hoje" && intent !== "ajuda") || patientDenied) {
    // recusas e bloqueios são do sistema, não do modelo
    reply = buildDemoReply({ intent, screen, facts, patientFacts, patientDenied, clinical });
  } else if (onePatient && !focus && namesSeveralPatients(message, patients)) {
    reply = ONE_PATIENT_ONLY;
  } else {
    reply = SAFE_FALLBACK;
    let nudge = "";
    // Prazo para o modelo: passou dele, vale o texto pronto do sistema (D291).
    const until = Date.now() + MODEL_BUDGET_MS;
    const onlyDraft = intent === "rascunho_mensagem";
    const ready = onlyDraft && patientFacts ? buildDemoReply({ intent, screen, facts, patientFacts, patientDenied, clinical }) : null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const left = until - Date.now();
      if (left < 1000) break;
      try {
        const out = await openaiReply(key, buildSystemPrompt(), buildUserPrompt(screen, request, facts, onlyDraft) + nudge, left, onlyDraft);
        const raw = onlyDraft ? toDraftReply(out, ready?.draft?.patientName ?? null, ready?.draft?.fields ?? []) : toAiReply(out);
        const parsed = raw && withCleanSources(raw, facts);
        if (parsed?.draft && parsed.draft.kind !== "lista_ligacoes") {
          // O modelo escreveu um texto para paciente num pedido tratado como lista: refaz só com os fatos do destinatário.
          if (!onePatient) {
            onePatient = true;
            facts = factsForOnePatient(facts, focus);
            continue;
          }
          // Nada do que aparece junto do texto pode citar outro paciente, nem quando o pedido citou mais de um.
          if (citesOtherPatient(replyText(parsed), patients, focus)) {
            reply = ONE_PATIENT_ONLY;
            continue;
          }
          if (asksClinicTask(parsed.draft.body)) {
            nudge = "\n\nREFAÇA: o paciente não registra atendimento, consulta nem acompanhamento. Se for convidar a registrar, fale em peso, foto, treino, refeições, água ou sono.";
            continue;
          }
          if (!focus && affirmsSituation(parsed.draft.body)) {
            nudge = "\n\nREFAÇA: o texto anterior afirmou a situação de quem recebe. Só convide, sem 'notamos', sem 'você está' e sem dizer que algo está marcado.";
            continue;
          }
        }
        if (parsed && validateReply(parsed, facts).ok) {
          if (parsed.draft && patientFacts) {
            parsed.draft.patientId = patientFacts[0]?.patientId ?? null;
            parsed.draft.patientName = String(patientFacts[0]?.value ?? "") || null;
          }
          reply = parsed;
          break;
        }
      } catch (_e) {
        // tenta de novo; depois resposta segura
      }
    }
  }
  if (reply === SAFE_FALLBACK && intent === "rascunho_mensagem" && patientFacts) reply = buildDemoReply({ intent, screen, facts, patientFacts, patientDenied, clinical });
  // Rascunho sem destinatário: o nome na próxima mensagem refaz o texto para aquele paciente.
  if (intent === "rascunho_mensagem" && reply.draft && !focus) needs = "rascunho_mensagem";
  // Rede de segurança: a saída do demo também passa pela validação.
  if (!systemSummary && !agendaList && !validateReply(reply, facts).ok) reply = SAFE_FALLBACK;

  // Rastro gravado sem segurar a resposta (desempenho): o id nasce aqui e a gravação termina em segundo plano.
  const requestId = crypto.randomUUID();
  const trace = admin.from("vertexa_ai_events").insert({
    id: requestId, clinic_id: clinicId, profile_id: prof.id, kind: "pedido", screen: screen.screen, patient_id: patientFacts?.[0]?.patientId ?? null,
    mode, intent, draft_kind: reply.draft?.kind ?? null, blocked: reply.blocked,
  }).then(({ error }) => { if (error) console.error("vertexa-ai: rastro não gravado", error.code); });
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: PromiseLike<unknown>) => void } }).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(trace); else await trace;

  return jsonResponse({ mode, reply, needs, request_id: requestId, traced: true });
});
