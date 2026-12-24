// Ler PDF/foto (redesign P5) — regras PURAS da tela de Conferência: o que bloqueia o "Confirmar", quantos campos foram
// corrigidos e como o rascunho conferido vira os payloads dos caminhos de gravação que JÁ existem. Sem I/O.
import { hasClinicalAccess } from "../../../supabase/functions/_shared/docread/access";
import { parseDateBR, parseNumberBR, stripAccents } from "../../../supabase/functions/_shared/docread/numbers";
import { tidyDayName } from "../../../supabase/functions/_shared/docread/dayName";
import { imcDivergence, parseTime, SEGMENTS, validateValue } from "../../../supabase/functions/_shared/docread/validate";
import { pendingFoodLinks, chosenFood, type FoodCheck } from "./docFoodLinks";
import type { DocKind, DocReadResult, ReadField } from "../../../supabase/functions/_shared/docread/types";
import { validateAssessment, type AssessmentForm, type ValidateResult } from "@/lib/domain/anthropometry";
import { canWriteSurface, DISCIPLINE_REASON, type DisciplinePermissions, type ScopedSurface } from "@/lib/domain/disciplines";
import type { MealInput } from "@/lib/api/planMutations";
import type { WorkoutInput } from "@/lib/api/planMutations";
import type { ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";
import { buildExerciseMatcher, suggestByRegion, type ExerciseMatch } from "@/lib/domain/exerciseMatch";
import type { WeekBlockInput, WorkoutExerciseInput } from "@/lib/api/planMutations";
import type { BlockKind } from "@/lib/domain/trainingBlocks";
import { blocksLog as blocksLogOf, pendingBlocks, reopenOnEdit, type BlockCheck } from "./docBlocks";

export type { DocKind, DocReadResult, ReadField };

export const DOC_KIND_SURFACE: Record<DocKind, ScopedSurface> = {
  bioimpedancia: "bodyAssessment",
  dieta: "nutrition",
  treino: "workout",
};

export const DOC_KIND_LABEL: Record<DocKind, string> = {
  bioimpedancia: "Bioimpedância",
  dieta: "Plano alimentar",
  treino: "Treino",
};

export const IMPORT_BUTTON_LABEL: Record<DocKind, string> = {
  bioimpedancia: "Ler bioimpedância de um PDF ou foto",
  dieta: "Ler dieta de um PDF ou foto",
  treino: "Ler treino de um PDF ou foto",
};

/** Texto fixo do selo do modo demonstração (sem OPENAI_API_KEY). */
export const DEMO_BADGE = "Modo demonstração: leio só PDFs com texto, por regras simples, até a Vertexa IA ser ativada neste ambiente.";

export interface ImportAccess {
  /** Papel clínico (Recepção/Financeiro/Estoquista = false). */
  clinical: boolean;
  /** Pode escrever o que o documento vira (disciplina). */
  canWrite: boolean;
  /** Mostra o botão? Sem papel clínico some; sem disciplina aparece travado com o motivo. */
  visible: boolean;
  reason: string | null;
}

/** Quem vê/usa o botão. A função e a RLS decidem de novo no servidor. */
export function importAccess(kind: DocKind, perms: DisciplinePermissions, isAdmin: boolean, staffRoles: string[], loading = false): ImportAccess {
  const clinical = !loading && hasClinicalAccess(isAdmin, staffRoles);
  const surface = DOC_KIND_SURFACE[kind];
  const canWrite = clinical && canWriteSurface(perms, surface);
  return { clinical, canWrite, visible: clinical, reason: canWrite ? null : DISCIPLINE_REASON[surface] };
}

// ───────────────────────── estado da Conferência
export interface ConferenceState {
  values: Record<string, string>;
  /** Campo incerto que o profissional tocou e confirmou. */
  checked: Record<string, boolean>;
  /** Treino: escolha do profissional para o vínculo de cada exercício com a biblioteca (id do item, ou LINK_NONE = manter como digitado: exercício livre, com a etiqueta Digitado no editor). */
  links?: Record<string, string>;
  /** Treino: o que a correspondência com a biblioteca achou para cada exercício (chave "d0.e1"). Preenchido quando o catálogo carrega. */
  matches?: Record<string, ExerciseMatch>;
  /** Dieta (Quadro #2680): alimento SEM alerta que entrou num "Conferir bloco" (os incertos usam `checked`). */
  reviewed?: Record<string, boolean>;
  /** Dieta: refeição (bloco) conferida — quem e quando. */
  blocks?: Record<string, BlockCheck>;
  /** Dieta: o que a biblioteca de alimentos reconheceu (ausente = ainda não consultada / sem consulta). */
  foods?: FoodCheck;
  /** Dieta: escolha do profissional para alimento fora da biblioteca (id do alimento, ou LINK_NONE = manter como no documento). */
  foodLinks?: Record<string, string>;
  /** Texto que a própria pessoa escreveu e ainda ajusta no editor (Quadro #3428): não pede "Conferir bloco"; só o que tem alerta segura. */
  typed?: boolean;
}

/** Escolha "manter o nome como está no documento" (sem ligar à biblioteca). */
export const LINK_NONE = "__none__";

export function initConference(result: DocReadResult): ConferenceState {
  return {
    values: Object.fromEntries(result.fields.map((f) => [f.key, f.value ?? ""])),
    checked: {},
  };
}

/** Editar um incerto tira o "conferido": o novo valor precisa ser confirmado de novo. */
export function setFieldValue(result: DocReadResult, st: ConferenceState, key: string, value: string): ConferenceState {
  const f = result.fields.find((x) => x.key === key);
  if (!f) return st;
  const checked = { ...st.checked };
  if (f.uncertain) delete checked[key];
  // valor mudou dentro de um bloco conferido: o bloco reabre (Quadro #2680)
  return reopenOnEdit({ ...st, values: { ...st.values, [key]: value }, checked }, key);
}

export function fieldError(kind: DocKind, f: ReadField, st: ConferenceState, today: string): string | null {
  return validateValue(kind, f.key, st.values[f.key], f.required, today);
}

/** Alimento de refeição ("m0.i2", "m1o2.i0"): nunca fica conferido com a quantidade vazia (Quadro #2663). */
export const isDietItemKey = (kind: DocKind, key: string) => kind === "dieta" && /^m\d+(?:o\d+)?\.i\d+$/.test(key);
export const emptyDietItem = (kind: DocKind, st: ConferenceState, key: string) => isDietItemKey(kind, key) && (st.values[key] ?? "").trim() === "";

/** Confirma um incerto (só se o valor atual é aceito pelas regras e, em alimento, não está vazio). */
export function markChecked(kind: DocKind, result: DocReadResult, st: ConferenceState, key: string, today: string): ConferenceState {
  const f = result.fields.find((x) => x.key === key);
  if (!f || fieldError(kind, f, st, today) || emptyDietItem(kind, st, key)) return st;
  return { ...st, checked: { ...st.checked, [key]: true } };
}

/** Escolher uma das alternativas lidas já conta como conferido. */
export function pickOption(kind: DocKind, result: DocReadResult, st: ConferenceState, key: string, option: string, today: string): ConferenceState {
  return markChecked(kind, result, setFieldValue(result, st, key, option), key, today);
}

export interface ConferenceStatus {
  /** Incertos que ainda não foram conferidos. */
  pending: string[];
  /** Campos (certos ou incertos) com valor recusado pelas regras. */
  invalid: string[];
  /** Dieta (Quadro #2680): refeições (blocos) ainda não conferidas com "Conferir bloco". */
  pendingBlocks: string[];
  /** Treino: exercícios com candidatos na biblioteca (parecidos/ambíguos) que o profissional ainda não resolveu. */
  pendingLinks: string[];
  /** Dieta: alimentos fora da biblioteca com um parecido sugerido e ainda sem resposta. */
  pendingFoods: string[];
  canConfirm: boolean;
  /** Mensagem do rodapé (como no protótipo: "Revise 2 campos para liberar"). */
  hint: string;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function conferenceStatus(kind: DocKind, result: DocReadResult, st: ConferenceState, today: string): ConferenceStatus {
  // alimento com quantidade vazia nunca está conferido, mesmo que o selo tenha sido posto antes
  const pending = result.fields.filter((f) => (f.uncertain && !st.checked[f.key]) || emptyDietItem(kind, st, f.key)).map((f) => f.key);
  const invalid = result.fields.filter((f) => fieldError(kind, f, st, today) != null).map((f) => f.key);
  const nothing = result.fields.length === 0;
  const invalidOnly = invalid.filter((k) => !pending.includes(k));
  const pendingLinks = kind === "treino" ? pendingExerciseLinks(st) : [];
  const blocksOpen = kind === "dieta" && !nothing && !st.typed ? pendingBlocks(result, st, today) : [];
  const pendingFoods = kind === "dieta" ? pendingFoodLinks(st) : [];
  const checkingFoods = kind === "dieta" && st.foods?.status === "loading";
  let hint = "";
  if (nothing) hint = "Nada foi lido neste arquivo. Cancele e monte à mão.";
  else if (pending.length > 0) hint = `Revise ${pending.length} ${plural(pending.length, "campo", "campos")} em laranja para liberar.`;
  else if (invalidOnly.length > 0) hint = `Corrija ${invalidOnly.length} ${plural(invalidOnly.length, "campo", "campos")} com valor inválido.`;
  else if (pendingLinks.length > 0) hint = `Escolha na biblioteca ${pendingLinks.length} ${plural(pendingLinks.length, "exercício", "exercícios")} (ou mantenha como digitado) para liberar.`;
  else if (checkingFoods) hint = "Procurando os alimentos na biblioteca…";
  else if (pendingFoods.length > 0) hint = `Confirme ${pendingFoods.length} ${plural(pendingFoods.length, "alimento", "alimentos")} fora da biblioteca (use o parecido ou mantenha como no documento) para liberar.`;
  else if (blocksOpen.length > 0) hint = `Falta conferir ${blocksOpen.length} ${plural(blocksOpen.length, "refeição", "refeições")} (use "Conferir bloco") para liberar.`;
  else if (st.typed) hint = "Nada foi salvo ainda. Ajuste o que quiser no editor antes de salvar.";
  else hint = kind === "bioimpedancia" ? "Tudo conferido. Nada foi salvo ainda." : "Tudo conferido. O plano atual será substituído ao confirmar.";
  return { pending, invalid, pendingLinks, pendingFoods, pendingBlocks: blocksOpen, canConfirm: !nothing && pending.length === 0 && invalid.length === 0 && pendingLinks.length === 0 && pendingFoods.length === 0 && !checkingFoods && blocksOpen.length === 0, hint };
}

// ───────────────────────── treino × biblioteca de exercícios
export interface ImportedItem {
  key: string;
  group: string;
  /** Nome escrito no documento (para linha que não foi entendida, o texto da linha). */
  name: string;
  /** null = musculação (sem campo de tipo); "" = linha ainda sem tipo; senão o valor lido. */
  tipo: string | null;
  region: string | null;
}

/** Itens do treino lido (exercícios, aquecimento, cardio e mobilidade), na ordem do documento. */
export function workoutItems(result: DocReadResult): ImportedItem[] {
  const out = new Map<string, ImportedItem>();
  const val = (k: string) => result.fields.find((f) => f.key === k)?.value ?? null;
  for (const f of result.fields) {
    const ek = f.key.split(".").slice(0, 2).join(".");
    if (out.has(ek)) continue;
    const named = val(`${ek}.name`);
    out.set(ek, {
      key: ek, group: f.group ?? "", name: (named ?? f.label.split(" · ")[0]).trim(),
      tipo: result.fields.some((x) => x.key === `${ek}.tipo`) ? (val(`${ek}.tipo`) ?? "") : null,
      region: val(`${ek}.region`),
    });
  }
  return [...out.values()];
}

/** Chaves de exercício ("d0.e1") do treino lido, na ordem do documento, com o nome escrito nele. */
export function workoutExercises(result: DocReadResult): { key: string; group: string; name: string }[] {
  return workoutItems(result).map(({ key, group, name }) => ({ key, group, name }));
}

/** Parte da biblioteca que faz sentido para cada tipo de item (cardio só com cardio; mobilidade com mobilidade/equilíbrio). */
export function libraryForTipo(tipo: string | null, library: ExerciseLibraryItem[]): ExerciseLibraryItem[] {
  if (tipo === "cardio") return library.filter((i) => i.modality === "cardio" || i.groupKey === "cardio");
  if (tipo === "mobilidade") return library.filter((i) => i.modality === "mobilidade" || i.modality === "equilibrio" || i.modality === "estabilidade" || i.groupKey === "mobilidade");
  return library;
}

/** Correspondência de cada item do treino com a biblioteca (nome, apelido ou sinônimo simples; mobilidade também pela região do corpo). */
export function matchWorkout(result: DocReadResult, library: ExerciseLibraryItem[]): Record<string, ExerciseMatch> {
  const matchers = new Map<string, ReturnType<typeof buildExerciseMatcher>>();
  const matcherFor = (tipo: string | null) => {
    const k = tipo === "cardio" || tipo === "mobilidade" ? tipo : "todos";
    if (!matchers.has(k)) matchers.set(k, buildExerciseMatcher(libraryForTipo(k === "todos" ? null : k, library)));
    return matchers.get(k)!;
  };
  const out: Record<string, ExerciseMatch> = {};
  for (const it of workoutItems(result)) {
    if (it.tipo === "" || it.tipo === "ignorar") continue; // linha ainda sem tipo: o profissional decide primeiro
    const m = matcherFor(it.tipo).match(it.name);
    // treino ditado (Quadro #3428): o que não existe na biblioteca mostra os parecidos e espera a escolha do profissional
    const near = (result.suggestions?.[it.key] ?? []).map((id) => library.find((l) => l.id === id)).filter((x): x is ExerciseLibraryItem => Boolean(x));
    if (near.length && m.status !== "linked") {
      out[it.key] = { status: "similar", item: null, candidates: [...new Set([...near, ...m.candidates])].slice(0, 4), via: null };
      continue;
    }
    out[it.key] = m.status === "none" && it.tipo === "mobilidade" ? suggestByRegion(it.region, libraryForTipo("mobilidade", library)) : m;
  }
  return out;
}

export function attachMatches(st: ConferenceState, matches: Record<string, ExerciseMatch> | undefined): ConferenceState {
  return st.matches === matches ? st : { ...st, matches };
}

/** Item da biblioteca a que o exercício fica ligado: a escolha do profissional, ou o achado automático (só quando é um item certo). */
export function linkedExercise(st: ConferenceState, ek: string): ExerciseLibraryItem | null {
  const m = st.matches?.[ek];
  if (!m) return null;
  const choice = st.links?.[ek];
  if (choice === LINK_NONE) return null;
  if (choice) return [m.item, ...m.candidates].find((i) => i?.id === choice) ?? null;
  return m.status === "linked" ? m.item : null;
}

/** Parecido/ambíguo sem escolha ainda (bloqueia o Confirmar). "Não achei" não bloqueia: fica como texto livre. */
export function pendingExerciseLinks(st: ConferenceState): string[] {
  return Object.entries(st.matches ?? {})
    .filter(([ek, m]) => (m.status === "ambiguous" || m.status === "similar") && !st.links?.[ek])
    .map(([ek]) => ek);
}

export function setExerciseLink(st: ConferenceState, ek: string, choice: string): ConferenceState {
  const links = { ...(st.links ?? {}) };
  if (choice) links[ek] = choice;
  else delete links[ek];
  return { ...st, links };
}

/** Quantos campos o profissional mudou em relação ao que foi lido (só o número, nunca os valores). */
export function correctedCount(result: DocReadResult, st: ConferenceState): number {
  const norm = (s: string | null | undefined) => (s ?? "").trim().replace(/\s+/g, " ");
  return result.fields.filter((f) => norm(st.values[f.key]) !== norm(f.value)).length;
}

// ───────────────────────── Conferência → caminhos existentes
const isoOf = (br: string) => parseDateBR(br);

/** Bioimpedância → payload de body_assessments (mesma validação do lançamento manual; extras vão em measurements). */
export function buildAssessment(st: ConferenceState, today: string): ValidateResult {
  const v = (k: string) => (st.values[k] ?? "").trim();
  const day = isoOf(v("data")) ?? "";
  const extras: Record<string, unknown> = {};
  const put = (k: string, name: string, integer = false) => {
    const n = parseNumberBR(v(k), { integer });
    if (n != null) extras[name] = n;
  };
  put("massa_magra", "massa_magra_kg");
  put("massa_muscular", "massa_muscular_kg");
  put("agua", "agua_corporal_l");
  put("gordura_visceral", "gordura_visceral_nivel", true);
  put("tmb", "tmb_kcal", true);
  put("altura", "altura_cm");
  put("imc", "imc_laudo");
  put("massa_gorda", "massa_gorda_kg");
  // IMC lido nunca substitui o calculado: a divergência fica gravada junto
  if (imcDivergence(parseNumberBR(v("imc")), parseNumberBR(v("peso")), parseNumberBR(v("altura"))) != null) extras.imc_divergente = true;
  for (const [section, name] of [["magra", "massa_magra_kg"], ["gord", "gordura_kg"]] as const) {
    const parts = SEGMENTS.flatMap((s) => {
      const n = parseNumberBR(v(`seg_${section}_${s.id}`));
      return n == null ? [] : [[s.id, n] as const];
    });
    if (parts.length) extras.segmentos = { ...(extras.segmentos as object | undefined), [name]: Object.fromEntries(parts) };
  }
  const form: AssessmentForm = {
    day,
    method: "bioimpedancia",
    weight: v("peso"),
    bodyFat: v("gordura_pct"),
    measures: { cintura: v("cintura"), quadril: v("quadril"), abdomen: v("abdomen") },
    notes: "Importada de documento e conferida pelo profissional.",
  };
  return validateAssessment(form, today, extras);
}

const fmtQty = (label: string, qty: string) => (qty.trim() ? `${label} — ${qty.trim()}` : label);

/** "100 g" / "2 un" / "30 g com água" → número e unidade (o resto é complemento e não vira medida). */
function splitQty(qty: string): { quantity: number | null; unit: string | null } {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*([A-Za-zÀ-ÿ]+)?/.exec(qty);
  if (!m) return { quantity: null, unit: null };
  const n = Number(m[1].replace(",", "."));
  return { quantity: Number.isFinite(n) && n > 0 ? n : null, unit: m[2] ? m[2].toLowerCase() : null };
}

/** Dieta → refeições do plano alimentar (as mesmas de saveNutritionPlan). */
export function buildMeals(result: DocReadResult, st: ConferenceState): MealInput[] {
  const fieldsOf = (gid: string) => result.fields.filter((f) => f.group === gid && /\.i\d+$/.test(f.key));
  // nome do documento, a não ser que o profissional tenha escolhido o alimento da biblioteca
  const nameOf = (f: ReadField) => chosenFood(st, f.key)?.name ?? f.label;
  const itemsOf = (gid: string) => fieldsOf(gid).map((f) => fmtQty(nameOf(f), st.values[f.key] ?? ""));
  const kcalOf = (gid: string) => parseNumberBR(st.values[`${gid}.kcal`] ?? "", { integer: true });
  // Opção 1 = a própria refeição; opções 2+ (grupo com parent) = alternativas exclusivas, nunca somadas.
  return result.groups
    .filter((g) => !g.parent)
    .map((g) => {
      // todas as opções com item, na ordem: a posição na lista é o option_index (1 = a própria refeição, ou a 1ª que tiver item)
      const groups = [g, ...result.groups.filter((o) => o.parent === g.id).sort((a, b) => (a.option ?? 0) - (b.option ?? 0))]
        .filter((o) => itemsOf(o.id).length > 0)
        .slice(0, 6); // banco aceita até 5 alternativas (a 1ª sobe para a refeição)
      const opts = groups.map((o) => ({ g: o, items: itemsOf(o.id), calories: kcalOf(o.id) }));
      const first = opts[0];
      const meal: MealInput = {
        time: parseTime(st.values[`${g.id}.time`] ?? ""),
        name: g.title,
        items: first?.items ?? [],
        calories: first?.calories ?? null,
      };
      const rest = opts.slice(1, 6);
      if (rest.length > 0) meal.options = rest.map((o) => ({ items: o.items, calories: o.calories, ...(o.g.code ? { code: o.g.code } : {}), ...(o.g.dish ? { name: o.g.dish } : {}) }));
      if (first?.g.code) { meal.code = first.g.code; meal.dish = first.g.dish ?? null; }
      // meal_option_items: um registro por ingrediente, de todas as opções (valores por 100 g entram depois, pela calculadora)
      if (opts.some((o) => o.g.code)) {
        meal.optionItems = opts.map((o, i) => ({
          option_index: i + 1,
          items: fieldsOf(o.g.id).map((f) => {
            const food = chosenFood(st, f.key);
            return { name: nameOf(f), ...splitQty(st.values[f.key] ?? ""), ...(food ? { food_id: food.id } : {}) };
          }),
        }));
      }
      return meal;
    });
}

const MUSCLE_HINTS: Array<[string, RegExp]> = [
  ["chest", /peito|supino|crucifixo|peck|crossover/],
  ["triceps", /triceps|testa|frances/],
  ["biceps", /biceps|rosca/],
  ["lats", /costas|puxada|remada|dorsal|barra fixa|pulldown/],
  ["shoulders", /ombro|desenvolvimento|elevacao lateral|elevacao frontal/],
  ["quadriceps", /quadriceps|agachamento|leg press|extensora|afundo|perna/],
  ["hamstrings", /posterior|flexora|stiff|mesa flexora/],
  ["glutes", /gluteo|elevacao pelvica|hip thrust/],
  ["calves", /panturrilha|gemeos/],
  ["abs", /abdomen|abdominal|prancha/],
  ["traps", /trapezio|encolhimento/],
  ["lower_back", /lombar/],
  ["forearms", /antebraco/],
];

/** Grupos musculares por palavra-chave, na ordem em que aparecem no texto (só quando o nome deixa claro; senão vazio — nunca chuta). */
export function inferMuscles(text: string): string[] {
  const t = stripAccents(text);
  return MUSCLE_HINTS.map(([k, re]) => [k, t.search(re)] as const)
    .filter(([, at]) => at >= 0)
    .sort((a, b) => a[1] - b[1])
    .map(([k]) => k);
}

const BLOCK_KIND_SET: readonly string[] = ["aquecimento", "cardio", "mobilidade"];

/** Um item do treino lido e conferido → exercício do plano (musculação) ou bloco de aquecimento/cardio/mobilidade. null = "Não importar". */
function itemToExercise(result: DocReadResult, st: ConferenceState, ek: string): WorkoutExerciseInput | null {
  // leitura em tabela (Quadro #2689): o documento trouxe faixa de repetições/descanso ou RIR → séries por tipo (set_plan) e RIR do editor novo
  const tableRead = result.fields.some((f) => /\.(?:repsmax|restmax|rir|pse)$/.test(f.key));
  const hasTipo = result.fields.some((f) => f.key === `${ek}.tipo`);
  const tipo = hasTipo ? (st.values[`${ek}.tipo`] ?? "").trim() : "forca";
  if (tipo === "ignorar" || tipo === "") return null;
  const label = result.fields.find((f) => f.key.startsWith(`${ek}.`))?.label ?? ek;
  const typed = (st.values[`${ek}.name`] ?? "").trim();
  const name = typed || label.split(" · ")[0].trim();
  const num = (k: string, integer = false) => parseNumberBR(st.values[`${ek}.${k}`] ?? "", { integer });
  const lib = linkedExercise(st, ek);
  const note = (st.values[`${ek}.note`] ?? "").trim();
  if (tipo === "forca") {
    const load = num("load");
    const rest = num("rest", true);
    const restMax = num("restmax", true);
    const sets = num("sets", true);
    const reps = num("reps", true);
    const repsMax = num("repsmax", true);
    const out: WorkoutExerciseInput = {
      // ligado à biblioteca = o nome oficial do catálogo (é por ele que a animação aparece no app)
      name: lib ? lib.name : name,
      muscle_groups: lib && lib.muscleGroups.length > 0 ? lib.muscleGroups : inferMuscles(name),
      // sets/reps continuam preenchidos para o app atual (reps = o mínimo da faixa); a faixa inteira vai no set_plan
      sets, reps, load_kg: load != null && load > 0 ? load : null,
    };
    if (sets != null && sets > 0 && tableRead) {
      const text = reps == null ? null : repsMax != null && repsMax > reps ? `${reps}-${repsMax}` : String(reps);
      out.set_plan = [{ type: "working", count: Math.min(20, sets), reps: text }];
    }
    const rir = rangeText(st.values[`${ek}.rir`], st.values[`${ek}.rirmax`]);
    const pse = (st.values[`${ek}.pse`] ?? "").trim();
    if (rir) out.rir = rir;
    else if (pse) out.rir = `PSE ${pse}`;
    if (rest != null && rest > 0) out.rest_seconds = rest;
    // descanso em faixa: a coluna do banco guarda um número (o mínimo); a faixa inteira segue na instrução do exercício
    const restRange = rest != null && restMax != null && restMax > rest ? `Descanso: ${restText(rest, restMax)}.` : "";
    const notes = [note, restRange].filter(Boolean).join(" ");
    if (notes) out.notes = notes;
    return out;
  }
  if (!BLOCK_KIND_SET.includes(tipo)) return null;
  const sec = num("sec", true);
  const min = num("min");
  const km = num("km");
  const hr = /^(\d{2,3})(?:\s*[-–]\s*(\d{2,3}))?$/.exec((st.values[`${ek}.hr`] ?? "").trim());
  const load = num("load");
  const region = (st.values[`${ek}.region`] ?? "").trim();
  const out: WorkoutExerciseInput = {
    name: lib ? lib.name : name,
    muscle_groups: [],
    kind: tipo as BlockKind,
    sets: num("sets", true), reps: num("reps", true), load_kg: load != null && load > 0 ? load : null,
    duration_seconds: sec ?? (min != null ? Math.round(min * 60) : null),
    distance_m: km != null ? Math.round(km * 1000) : null,
    intensity: (st.values[`${ek}.intensity`] ?? "").trim() || null,
    hr_min: hr ? Number(hr[1]) : null,
    hr_max: hr ? Number(hr[2] ?? hr[1]) : null,
    mobility_region: tipo === "mobilidade" && region ? region : null,
    library_id: lib?.id ?? null,
  };
  if (note) out.notes = note;
  return out;
}

/** "1" + "2" → "1-2"; só o mínimo → "1"; vazio → null. */
function rangeText(lo: string | undefined, hi: string | undefined): string | null {
  const a = (lo ?? "").trim(), b = (hi ?? "").trim();
  if (!a) return null;
  return b && b !== a ? `${a}-${b}` : a;
}
/** 120 e 180 s → "2-3 min"; 60 e 90 s → "60-90 s". */
function restText(lo: number, hi: number): string {
  return lo % 60 === 0 && hi % 60 === 0 ? `${lo / 60}-${hi / 60} min` : `${lo}-${hi} s`;
}

const exerciseKeys = (result: DocReadResult, gid: string) => [...new Set(result.fields.filter((f) => f.group === gid).map((f) => f.key.split(".").slice(0, 2).join(".")))];

/** Treino → dias do plano de treino (os mesmos de saveWorkoutPlan). Blocos do dia (aquecimento, cardio, mobilidade) entram na ordem do documento. */
export function buildWorkouts(result: DocReadResult, st: ConferenceState): WorkoutInput[] {
  const days = result.groups.filter((g) => !g.id.startsWith("w"));
  // Letra do dia: a do documento ("Treino B"); "Dia 1" / "Superiores" recebem a próxima letra livre, na ordem do documento.
  const fixed = new Set(days.map((g) => /^Treino ([A-F])\b/.exec(g.title)?.[1]).filter((x): x is string => Boolean(x)));
  const free = "ABCDEF".split("").filter((l) => !fixed.has(l));
  return days.map((g) => {
    const letter = /^Treino ([A-F])\b/.exec(g.title)?.[1] ?? free.shift() ?? null;
    const exercises = exerciseKeys(result, g.id).map((ek) => itemToExercise(result, st, ek)).filter((e): e is WorkoutExerciseInput => e != null);
    const main = inferMuscles(`${g.subtitle ?? ""} ${g.title}`)[0] ?? exercises.flatMap((e) => e.muscle_groups)[0] ?? null;
    // "Treino A", "Treino A · Segunda" e "Dia 1 · Segunda": a letra identifica o dia, então o subtítulo do documento é o nome do dia
    const named = g.subtitle?.trim() ? (/^Treino [A-F]$|^(?:Treino [A-F]|Dia \d{1,2}) · /.test(g.title) ? g.subtitle.trim() : `${g.title} · ${g.subtitle.trim()}`) : g.title;
    return { letter, name: tidyDayName(named) || named, primary_muscle_group: main, estimated_minutes: null, exercises };
  });
}

/** Blocos da semana toda ("Cardio 3x por semana 30 min"): aquecimento/cardio/mobilidade sem dia. */
export function buildWeekBlocks(result: DocReadResult, st: ConferenceState): WeekBlockInput[] {
  const out: WeekBlockInput[] = [];
  for (const g of result.groups.filter((x) => x.id.startsWith("w"))) {
    for (const ek of exerciseKeys(result, g.id)) {
      const ex = itemToExercise(result, st, ek);
      if (!ex || !ex.kind || ex.kind === "forca") continue;
      const times = parseNumberBR(st.values[`${ek}.freq`] ?? "", { integer: true });
      out.push({ ...ex, kind: ex.kind as WeekBlockInput["kind"], times_per_week: times });
    }
  }
  return out;
}

export const IMPORTED_PLAN_TITLE: Record<Exclude<DocKind, "bioimpedancia">, string> = {
  dieta: "Plano alimentar importado",
  treino: "Treino importado",
};

/** Texto do título do documento em Documentos (a origem fica no nome: "lido pela Vertexa IA, conferido"). */
export function documentTitle(kind: DocKind, mode: "demo" | "openai", dateIso: string): string {
  const [y, m, d] = dateIso.split("-");
  return `${DOC_KIND_LABEL[kind]} · lido pela Vertexa IA${mode === "demo" ? " (demonstração)" : ""}, conferido em ${d}/${m}/${y}`;
}

/** Log por bloco para o rastro da leitura (só dieta; sem valores lidos). */
export const blocksLog = (kind: DocKind, result: DocReadResult, st: ConferenceState, today: string) => (kind === "dieta" ? blocksLogOf(result, st, today) : []);
