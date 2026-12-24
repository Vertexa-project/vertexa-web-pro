// vertexa-doc-read — Ler PDF/foto (bioimpedância, dieta, treino, suplementos) para a Conferência. verify_jwt=true.
// Entrada: { action:"read", patient_id, kind, file_path } | { action:"read_text", patient_id, text } (suplementos colados) | { action:"resolve", read_id, decision:"confirmado"|"descartado", fields_corrected?, document_id? }.
// Saída (read): { mode:"demo"|"openai", read_id, result }. Esta função NÃO grava dado clínico: o resultado é RASCUNHO e só a tela de
// Conferência (com o profissional) grava, pelos caminhos que já existem. Aqui fica só o rastro (quem enviou, quem confirmou, quantos
// campos foram corrigidos), sem os valores. Arquivo lido pelo JWT do usuário (RLS do Storage); sem OPENAI_API_KEY = modo demonstração.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { extractText, getDocumentProxy } from "npm:unpdf@1.9.1";
import mammoth from "npm:mammoth@1.8.0";
import { Buffer } from "node:buffer";
import { jsonResponse, preflight } from "../_shared/cors.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import { supabaseUser } from "../_shared/supabaseUser.ts";
import { aiKey, UUID_RE } from "../_shared/clinical/caller.ts";
import { canReadDocFor, canReadSupplementsFor, DOCX_MIME, hasClinicalAccess, MAX_FILE_BYTES, sniffMime } from "../_shared/docread/access.ts";
import { readDemo, readDietTable } from "../_shared/docread/demo.ts";
import { dietItemsGlued, dietTextIsComplete, readDietText } from "../_shared/docread/dietText.ts";
import { hasExerciseTable, layoutPagesForModel, layoutPagesForRules, toLayoutPage, type LayoutPage } from "../_shared/docread/pdfLayout.ts";
import { betterWorkout, rulesReadIsComplete } from "../_shared/docread/workoutChoice.ts";
import { normalizeModelOutput, unreadable } from "../_shared/docread/model.ts";
import { completeBioFromImage } from "../_shared/docread/bioSecondPass.ts";
import { openaiRead } from "../_shared/docread/openai.ts";
import { isDocKind, NOTICE_NO_TEXT, NOTICE_PHOTO_NEEDS_AI, NOTICE_UNREADABLE, type DocKind, type DocReadResult } from "../_shared/docread/types.ts";
import { isSupplementsKind, MAX_PASTED_TEXT, readSupplementsDemo, SUPPLEMENTS_KIND, type SuppReadResult, type SupplementsKind } from "../_shared/docread/supplements.ts";
import { normalizeSupplementsOutput, unreadableSupplements } from "../_shared/docread/supplementsModel.ts";
import { openaiReadSupplements, openaiReadWorkoutText } from "../_shared/docread/openai.ts";
import { MAX_WORKOUT_TEXT, normalizeTextModel, parseWorkoutText, textReadResult, WORKOUT_TEXT_SCHEMA, workoutTextIsComplete, workoutTextPrompt, type TextLibraryItem } from "../_shared/docread/workoutText.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const BUCKET = "patient-documents";
const MAX_PAGES = 10;

function todayBR(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

function toBase64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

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

/** Treino em PDF: itens de texto com posição (x/y) para ler a tabela por colunas, em vez do texto corrido. null = sem tabela de exercícios. */
async function pdfLayoutPages(bytes: Uint8Array): Promise<LayoutPage[] | null> {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const out: LayoutPage[] = [];
    for (let i = 1; i <= Math.min(pdf.numPages, MAX_PAGES); i++) {
      const tc = await (await pdf.getPage(i)).getTextContent();
      out.push(toLayoutPage(tc.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>));
    }
    return hasExerciseTable(out) ? out : null;
  } catch (_e) {
    return null;
  }
}

/** DOCX → texto corrido (Quadro #2663): um parágrafo por linha, o mesmo formato que o leitor de regras espera de um PDF. */
async function docxPages(bytes: Uint8Array): Promise<string[] | null> {
  try {
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    const text = value.replace(/\n{2,}/g, "\n").trim();
    return text ? [text] : null;
  } catch (_e) {
    return null;
  }
}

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

/** Grava em segundo plano sem segurar a resposta (desempenho). */
/** Log de blocos conferidos vindo da tela → só o que cabe no registro: nome curto, horário entre a leitura e agora, contagens inteiras; até 30. */
function cleanBlocksLog(raw: unknown, profileId: string, createdAt: string): Row[] {
  if (!Array.isArray(raw)) return [];
  const lo = Date.parse(createdAt) || 0;
  const hi = Date.now() + 5 * 60 * 1000;
  const out: Row[] = [];
  for (const b of raw.slice(0, 30)) {
    const r = (b ?? {}) as Row;
    const block = typeof r.block === "string" ? r.block.trim().slice(0, 60) : "";
    const t = Date.parse(String(r.at ?? ""));
    const checked = Number(r.checked), total = Number(r.total);
    if (!block || !Number.isFinite(t) || !Number.isInteger(checked) || !Number.isInteger(total) || checked < 0 || total < 0 || checked > total || total > 200) continue;
    out.push({ block, by: profileId, at: new Date(Math.min(Math.max(t, lo), hi)).toISOString(), checked, total });
  }
  return out;
}

function background(p: PromiseLike<unknown>): void {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: PromiseLike<unknown>) => void } }).EdgeRuntime;
  const safe = Promise.resolve(p).catch((e) => console.error("vertexa-doc-read: segundo plano falhou", String(e)));
  if (rt?.waitUntil) rt.waitUntil(safe);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);

  const token = (req.headers.get("Authorization") ?? "").replace(/^bearer\s+/i, "").trim();
  if (!token) return jsonResponse({ error: "unauthenticated" }, 401);
  const uid = jwtSub(token);
  if (!uid) return jsonResponse({ error: "unauthenticated" }, 401);
  const body = (await req.json().catch(() => null)) as Row | null;
  if (!body) return jsonResponse({ error: "invalid_body" }, 400);
  // Aquecimento: a tela chama ao abrir o seletor de arquivo, para a leitura não pagar a partida da função.
  if (body.action === "ping") return jsonResponse({ ok: true });

  const user = supabaseUser(req);
  const admin = supabaseAdmin();

  // ---- quem chama (RLS: só enxerga o que é dele), já com as disciplinas — uma ida só
  const mePromise = user.from("professionals")
    .select("id, clinic_id, profile_id, profile:profiles!professionals_profile_id_fkey!inner ( auth_user_id ), disciplines:professional_disciplines ( discipline )")
    .eq("profile.auth_user_id", uid)
    .then(({ data }) => (data ?? []).find((p: Row) => p.clinic_id) as Row | undefined);

  // Autorização comum: papel clínico (Recepção/Financeiro/Estoquista não), acesso ao paciente e disciplina que escreve aquele plano.
  // O acesso ao paciente não depende de quem é o profissional: corre junto com a busca do profissional.
  async function authorize(me: Row, patientId: string, kind: DocKind | SupplementsKind, chkP?: PromiseLike<{ data: unknown; error: unknown }>): Promise<Response | null> {
    const [{ data: acc }, chk] = await Promise.all([
      user.rpc("fin_my_access", { p_clinic: me.clinic_id }),
      chkP ?? user.rpc("vertexa_ai_can_access_patient", { p_patient: patientId }),
    ]);
    const roles: string[] = ((acc?.roles ?? []) as Row[]).map((r) => String(r.role));
    if (!hasClinicalAccess(Boolean(acc?.is_admin), roles)) return jsonResponse({ error: "sem_acesso" }, 403);
    if (chk.error || chk.data !== true) return jsonResponse({ error: "sem_acesso" }, 403);
    const mine = ((me.disciplines ?? []) as Row[]).map((d) => String(d.discipline));
    if (!(isSupplementsKind(kind) ? canReadSupplementsFor(mine) : canReadDocFor(kind, mine))) return jsonResponse({ error: "sem_disciplina" }, 403);
    return null;
  }

  // ---- decisão do profissional (rastro de quem confirmou / descartou)
  if (body.action === "resolve") {
    const rid = String(body.read_id ?? "");
    const decision = body.decision === "confirmado" || body.decision === "descartado" ? (body.decision as string) : null;
    if (!UUID_RE.test(rid) || !decision) return jsonResponse({ error: "invalid_request" }, 400);
    // O rastro da leitura é gravado em segundo plano: numa decisão muito rápida ele pode ainda estar chegando (espera curta).
    const loadOrig = async () => {
      for (let i = 0; i < 4; i++) {
        const { data } = await admin.from("vertexa_doc_reads").select("id, clinic_id, patient_id, kind, status, doc_path, fields_total, created_at").eq("id", rid).maybeSingle();
        if (data) return data as Row;
        await new Promise((r) => setTimeout(r, 400));
      }
      return null;
    };
    const [me, orig] = await Promise.all([mePromise, loadOrig()]);
    if (!me) return jsonResponse({ error: "forbidden" }, 403);
    if (!orig || orig.clinic_id !== me.clinic_id) return jsonResponse({ error: "forbidden" }, 403);
    if (orig.status !== "lido") return jsonResponse({ error: "already_resolved" }, 409);
    const denied = await authorize(me, orig.patient_id as string, orig.kind as DocKind | SupplementsKind);
    if (denied) return denied;
    const profileId = me.profile_id as string;

    const patch: Row = { status: decision, resolved_by: profileId, resolved_at: new Date().toISOString() };
    // Quadro #2680: quem conferiu cada bloco (refeição) e quando. O autor vem do JWT (nunca do corpo); do corpo só vêm nome do bloco, horário e contagens.
    const blocks = cleanBlocksLog(body.blocks, profileId, String(orig.created_at ?? ""));
    if (blocks.length > 0) patch.blocks_log = blocks;
    if (decision === "confirmado") {
      const corrected = Number(body.fields_corrected);
      patch.fields_corrected = Number.isInteger(corrected) && corrected >= 0 ? Math.min(corrected, Number(orig.fields_total ?? 0)) : 0;
      const docId = String(body.document_id ?? "");
      if (UUID_RE.test(docId)) {
        // o documento anexado precisa existir para este paciente (RLS do usuário)
        const { data: d } = await user.from("patient_documents").select("id").eq("id", docId).eq("patient_id", orig.patient_id).maybeSingle();
        if (d) patch.document_id = docId;
      }
    }
    const { data: upd, error } = await admin.from("vertexa_doc_reads").update(patch).eq("id", rid).eq("status", "lido").select("id");
    if (error) return jsonResponse({ error: "trace_failed" }, 500);
    if (!upd?.length) return jsonResponse({ error: "already_resolved" }, 409);
    // Descartar não deixa arquivo solto no bucket (o usuário não tem DELETE; quem apaga é o serviço).
    if (decision === "descartado" && orig.doc_path) background(admin.storage.from(BUCKET).remove([String(orig.doc_path)]));
    return jsonResponse({ ok: true, traced: true });
  }

  // ---- treino ditado ou escrito (Quadro #3428, C08): mesmo rascunho da Conferência, sem arquivo
  if (body.action === "workout_text") {
    const pid = String(body.patient_id ?? "");
    const text = String(body.text ?? "").trim();
    if (!UUID_RE.test(pid)) return jsonResponse({ error: "invalid_request" }, 400);
    if (text.length < 3) return jsonResponse({ error: "empty_text" }, 400);
    if (text.length > MAX_WORKOUT_TEXT) return jsonResponse({ error: "text_too_long" }, 413);
    const libP = user.from("exercise_library").select("id, name, aliases, muscle_primary_pt, modality, media_gif, suggest_rank, sort_order").eq("active", true).then((r) => r);
    const me = await mePromise;
    if (!me) return jsonResponse({ error: "forbidden" }, 403);
    const [denied, lib] = await Promise.all([authorize(me, pid, "treino"), libP]);
    if (denied) return denied;
    if (lib.error || !lib.data?.length) return jsonResponse({ error: "library_unavailable" }, 409);
    const library: TextLibraryItem[] = (lib.data as Row[]).map((r) => ({
      id: r.id, name: r.name, aliases: r.aliases ?? [], muscle: r.muscle_primary_pt, modality: r.modality, hasGif: Boolean(r.media_gif), rank: r.suggest_rank ?? 1000 + (r.sort_order ?? 0),
    }));
    let days = null;
    let mode: "demo" | "openai" = "demo";
    const key = aiKey();
    const rules = parseWorkoutText(text);
    if (key && workoutTextIsComplete(rules, text, library)) {
      days = rules; // texto claro: as regras leem exato e na hora
      mode = "openai";
    } else if (key) {
      try {
        days = normalizeTextModel(await openaiReadWorkoutText(key, workoutTextPrompt(), text, library.map((l) => l.name), WORKOUT_TEXT_SCHEMA), text, library);
        if (days?.length) mode = "openai";
      } catch (_e) {
        days = null; // IA fora do ar: segue pelas regras
      }
    }
    const result = textReadResult(days?.length ? days : rules, library, mode);
    const readId = crypto.randomUUID();
    background(admin.from("vertexa_doc_reads").insert({
      id: readId, clinic_id: me.clinic_id, patient_id: pid, kind: "treino", mode: result.mode, status: "lido", uploaded_by: me.profile_id, doc_path: null,
      fields_total: result.fields.length, fields_uncertain: result.fields.filter((f) => f.uncertain).length,
    }).then(({ error }) => { if (error) throw new Error(error.code ?? "insert"); }));
    return jsonResponse({ mode: result.mode, read_id: readId, result });
  }

  // ---- leitura
  const isText = body.action === "read_text";
  if (body.action !== "read" && !isText) return jsonResponse({ error: "invalid_request" }, 400);
  const patientId = String(body.patient_id ?? "");
  // texto colado: suplementos (padrão) ou o plano alimentar em texto livre (Quadro #3428, C07)
  const kind = isText ? (body.kind === "dieta" ? "dieta" : SUPPLEMENTS_KIND) : body.kind;
  const path = isText ? "" : String(body.file_path ?? "");
  const pasted = isText ? String(body.text ?? "") : "";
  if (!UUID_RE.test(patientId) || !(isDocKind(kind) || isSupplementsKind(kind))) return jsonResponse({ error: "invalid_request" }, 400);
  if (isText) {
    if (pasted.trim().length < 3) return jsonResponse({ error: "empty_text" }, 400);
    if (pasted.length > MAX_PASTED_TEXT) return jsonResponse({ error: "text_too_long" }, 413);
  } else if (!new RegExp(`^${patientId}/[A-Za-z0-9._-]{1,80}$`).test(path)) return jsonResponse({ error: "invalid_path" }, 400);

  // Tudo o que só depende do pedido corre junto; o arquivo baixado só é usado depois de autorizar.
  // (os construtores do supabase-js só disparam no `then`: `.then((r) => r)` faz a consulta começar já)
  const chkP = user.rpc("vertexa_ai_can_access_patient", { p_patient: patientId }).then((r) => r);
  const dlP = isText ? Promise.resolve({ data: null, error: null }) : user.storage.from(BUCKET).download(path);
  const patP = user.from("patients").select("profile:profiles ( full_name )").eq("id", patientId).maybeSingle().then((r) => r);
  const me = await mePromise;
  if (!me) return jsonResponse({ error: "forbidden" }, 403);
  const [denied, { data: blob, error: dlErr }, { data: pat }] = await Promise.all([authorize(me, patientId, kind, chkP), dlP, patP]);
  if (denied) return denied;
  const clinicId = me.clinic_id as string;
  const profileId = me.profile_id as string;
  const patientName = (pat as Row | null)?.profile?.full_name ?? null;
  const today = todayBR();

  let bytes = new Uint8Array(0);
  let mime: ReturnType<typeof sniffMime> = null;
  if (!isText) {
    if (dlErr || !blob) return jsonResponse({ error: "file_not_found" }, 404);
    if (blob.size > MAX_FILE_BYTES) return jsonResponse({ error: "file_too_large" }, 413);
    bytes = new Uint8Array(await blob.arrayBuffer());
    mime = sniffMime(bytes);
    if (!mime) return jsonResponse({ error: "unsupported_type" }, 415);
  }
  const isDocx = mime === DOCX_MIME;
  const isImage = !isText && mime !== "application/pdf" && !isDocx;
  const pages = isText ? [pasted] : isImage ? null : isDocx ? await docxPages(bytes) : await pdfPages(bytes);
  if (isDocx && pages === null) return jsonResponse({ error: "unreadable_file" }, 422);
  // Quadro #2689: treino em tabela lê por posição (colunas); o texto corrido continua para o aviso de nome e a conferência do que a IA devolve
  const layout = kind === "treino" && !isText && !isImage && !isDocx && pages ? await pdfLayoutPages(bytes) : null;
  const rulesPages = layout ? layoutPagesForRules(layout) : pages;
  const modelPages = layout ? layoutPagesForModel(layout) : pages;
  if (!isText && !isImage && pages === null && bytes.length > 0 && !new TextDecoder("latin1").decode(bytes.subarray(0, 2048)).includes("%PDF-")) {
    return jsonResponse({ error: "unreadable_file" }, 422);
  }

  const key = aiKey();
  const tableRead = kind === "dieta" ? readDietTable({ kind, pages: rulesPages, plainPages: pages, isImage, patientName, today }) : null;
  const workoutRules = kind === "treino" && rulesPages ? readDemo({ kind, pages: rulesPages, plainPages: pages, isImage, patientName, today }) : null;
  let result: DocReadResult | SuppReadResult;
  if (isSupplementsKind(kind)) {
    // Suplementos e manipulados (texto colado, PDF com texto ou foto): mesmo formato nos dois caminhos (regras ou IA).
    const demo = () => readSupplementsDemo({ pages, isImage, patientName }, NOTICE_PHOTO_NEEDS_AI, NOTICE_NO_TEXT);
    if (!key) result = demo();
    else {
      result = unreadableSupplements(NOTICE_UNREADABLE);
      let providerDown = false;
      for (let attempt = 0; attempt < 2 && !providerDown; attempt++) {
        try {
          const file = isText || isDocx ? null : { mime: mime as string, base64: toBase64(bytes), name: "documento" };
          const raw = await openaiReadSupplements(key, file, pages ? pages.join("\n\f\n") : null);
          const parsed = normalizeSupplementsOutput(raw, { sourceText: pages ? pages.join("\n") : null });
          if (parsed) { result = parsed; break; }
        } catch (_e) {
          providerDown = true;
        }
      }
      if (providerDown) {
        const d = demo();
        result = { ...d, notice: d.notice ?? "A Vertexa IA não respondeu agora; li o texto pelas regras básicas. Confira tudo com atenção." };
      }
    }
  } else if (isText && kind === "dieta") {
    result = readDietText(pasted);
    if (key && dietTextIsComplete(result)) {
      result = { ...result, mode: "openai" }; // texto claro: as regras leem exato e na hora
    } else if (key) {
      try {
        const parsed = normalizeModelOutput(kind, await openaiRead(key, kind, null, pasted), { pages, today, patientName });
        if (parsed && !(result.legible && dietItemsGlued(parsed as DocReadResult))) result = parsed;
        else if (parsed) result = { ...result, mode: "openai" };
      } catch (_e) {
        result.notice = result.notice ?? "A Vertexa IA não respondeu agora; li o texto pelas regras básicas. Confira tudo com atenção.";
      }
    }
  } else if (tableRead) {
    // Quadro #3429: plano em tabela com código — as regras leem exato; a IA não é chamada (e não pode estragar nem colar o kcal no item)
    result = { ...tableRead, mode: key ? "openai" : "demo" };
  } else if (key && workoutRules && rulesReadIsComplete(workoutRules)) {
    // Quadro #2660 (D262): treino que as regras entenderam inteiro sai na hora e exato, sem a IA
    result = { ...workoutRules, mode: "openai" };
  } else if (!key) {
    result = readDemo({ kind, pages: rulesPages, plainPages: pages, isImage, patientName, today });
  } else {
    result = unreadable(kind);
    let providerDown = false;
    const startedAt = Date.now();
    for (let attempt = 0; attempt < (workoutRules?.legible ? 1 : 2) && !providerDown; attempt++) {
      try {
        const raw = await openaiRead(key, kind, isDocx ? null : { mime: mime as string, base64: toBase64(bytes), name: "documento" }, modelPages ? modelPages.join("\n\f\n") : null);
        const parsed = normalizeModelOutput(kind, raw, { pages, today, patientName });
        if (parsed) { result = parsed; break; }
      } catch (_e) {
        providerDown = true; // falha de transporte/provedor não é erro de interpretação: não repete
      }
    }
    if (providerDown) {
      result = readDemo({ kind, pages: rulesPages, plainPages: pages, isImage, patientName, today });
      result.notice = result.notice ?? "A Vertexa IA não respondeu agora; li o texto do PDF pelas regras básicas. Confira tudo com atenção.";
    } else if (kind === "bioimpedancia" && !pages && !isDocx) {
      const file = { mime: mime as string, base64: toBase64(bytes), name: "documento" };
      result = await completeBioFromImage(result as DocReadResult, (only) => openaiRead(key, kind, file, null, only), { pages, today, patientName }, Date.now() - startedAt);
    } else if (kind === "treino") {
      const best = betterWorkout(result as DocReadResult, workoutRules);
      if (best) result = { ...best, mode: "openai" };
    }
  }
  const total = "items" in result ? result.items.length : result.fields.length;
  const uncertain = "items" in result ? result.items.filter((i) => i.uncertain).length : result.fields.filter((f) => f.uncertain).length;

  const readId = crypto.randomUUID();
  // Limpeza em segundo plano: leitura dessa pessoa aberta há mais de 1 h e nunca decidida (navegador fechado no meio da
  // Conferência) vira "descartado" sem autor (automático) e o arquivo solto sai do bucket — se não foi anexado em Documentos.
  background((async () => {
    const cutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { data: stale } = await admin.from("vertexa_doc_reads").select("id, doc_path")
      .eq("uploaded_by", profileId).eq("status", "lido").lt("created_at", cutoff).limit(20);
    if (!stale?.length) return;
    const paths = (stale as Row[]).filter((r) => r.doc_path).map((r) => String(r.doc_path)); // texto colado não tem arquivo
    const { data: used } = paths.length ? await admin.from("patient_documents").select("file_path").in("file_path", paths) : { data: [] };
    const keep = new Set(((used ?? []) as Row[]).map((d) => String(d.file_path)));
    await admin.from("vertexa_doc_reads").update({ status: "descartado", resolved_at: new Date().toISOString() })
      .in("id", (stale as Row[]).map((r) => r.id)).eq("status", "lido");
    const loose = paths.filter((x) => !keep.has(x));
    if (loose.length) await admin.storage.from(BUCKET).remove(loose);
  })());

  // Rastro em segundo plano: a Conferência leva segundos até a decisão, e o "resolve" só existe depois dela.
  background(admin.from("vertexa_doc_reads").insert({
    id: readId, clinic_id: clinicId, patient_id: patientId, kind, mode: result.mode, status: "lido", uploaded_by: profileId, doc_path: path || null,
    fields_total: total, fields_uncertain: uncertain,
  }).then(({ error }) => { if (error) throw new Error(error.code ?? "insert"); }));
  // DOCX: o texto lido volta só para a tela mostrar ao lado dos campos (não é gravado em lugar nenhum)
  return jsonResponse({ mode: result.mode, read_id: readId, result, ...(isDocx && pages ? { doc_text: pages.join("\n") } : {}) });
});
