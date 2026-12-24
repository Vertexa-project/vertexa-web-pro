// O plano montado (#3428 C15): junta a fonte com o que foi editado, diz o que falta e o que impede a aprovação.
import type { PlanSource, Check, ModuleDef, ModuleKey, ModuleState, PlanContent, PrintedSection } from "./types";
import { MODULES } from "./types";
import { hiddenPhrases, mark, mentionsHidden, unprescribedDose } from "./rules";
import { sourceLines } from "./sourceLines";
import { marksOf } from "./layout";

export const EMPTY_STATE: ModuleState = { on: null, text: null, base: null };

export interface Block {
  def: ModuleDef;
  on: boolean;
  /** Texto que a ficha dá hoje. */
  auto: string[];
  /** O que vale: o editado, ou o da fonte. */
  lines: string[];
  edited: ModuleState | null;
  /** Liga e desliga escolhido pelo profissional; null = padrão. */
  stateOn: boolean | null;
  /** Editado, e a fonte mudou depois. */
  stale: boolean;
  /** Linhas tiradas do PDF por citarem hipótese oculta. */
  hiddenHits: string[];
  doseHits: string[];
  marks: ReturnType<typeof marksOf>;
}

const split = (t: string): string[] => t.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);

export function emptyContent(periodFrom: string | null): PlanContent {
  return { version: 2, periodFrom, modules: {}, visibleDx: [], checks: {} };
}

/** Exames lidos por IA deste paciente, com a marca do que foi lido (muda a leitura, pede conferência de novo). */
export function readingChecks(s: PlanSource, content: PlanContent): Array<{ docId: string; title: string; lines: string[]; mark: string; check: Check | null }> {
  return s.examDocs.flatMap((d) => {
    const lines = s.readings.filter((r) => r.docId === d.id).flatMap((r) => r.lines);
    if (!lines.length) return [];
    const m = mark(lines);
    const c = content.checks[d.id];
    return [{ docId: d.id, title: d.title, lines, mark: m, check: c && c.mark === m ? c : null }];
  });
}

export function buildBlocks(s: PlanSource, content: PlanContent): Block[] {
  const all = () => true;
  // primeiro sem saber quem está ligado (os "quando houver" dependem do dado); depois a rotina com a escolha final
  const first = sourceLines(s, content, all);
  const isOn = (key: ModuleKey): boolean => {
    const def = MODULES.find((m) => m.key === key)!;
    if (def.mode === "core") return true;
    const st = content.modules[key];
    if (st?.on != null) return st.on;
    // diagnóstico sem "visível" marcado também liga o módulo: é ali que se marca
    return def.mode === "whenData" && (first[key].length > 0 || Boolean(st?.text) || (key === "diagnosticos" && s.diagnoses.length > 0));
  };
  const lines = sourceLines(s, content, isOn);
  const phrases = hiddenPhrases(s.hidden);
  return MODULES.map((def): Block => {
    const st = content.modules[def.key] ?? EMPTY_STATE;
    const auto = lines[def.key];
    const edited = st.text != null ? st : null;
    const effective = edited ? split(st.text!) : auto;
    const hiddenHits = effective.filter((l) => mentionsHidden(l, phrases));
    const visible = effective.filter((l) => !hiddenHits.includes(l));
    const typed = (l: string) => edited != null && !auto.includes(l);
    // texto da fonte registrada (plano, treino, avaliação) não é conferido como dose
    const registered = (l: string) => !typed(l) && ["alimentacao", "treino", "cardio", "composicao", "exames"].includes(def.key);
    return {
      def, on: isOn(def.key), auto, lines: visible, edited, stateOn: st.on,
      stale: edited != null && st.base !== mark(auto),
      hiddenHits,
      marks: marksOf(s, def.key, visible),
      doseHits: visible.filter((l) => !registered(l) && unprescribedDose(l, def.key, s.prescriptions, typed(l))),
    };
  });
}

export interface Review { blockers: string[]; pendencies: string[] }

/** blockers impedem "Aprovar e enviar"; pendencies só avisam (módulo sem dado não vira página em branco). */
export function reviewPlan(s: PlanSource, content: PlanContent, blocks: readonly Block[]): Review {
  const blockers: string[] = [];
  const pendencies: string[] = [];
  const on = blocks.filter((b) => b.on);
  for (const b of on) {
    const t = b.def.title;
    if (b.doseHits.length) blockers.push(`${t}: confira a dose em "${b.doseHits[0]}". Ela não está na prescrição registrada.`);
    if (b.hiddenHits.length) blockers.push(`${t}: há um trecho com hipótese oculta. Tire o trecho ou marque a hipótese como visível na consulta.`);
    if (b.def.key === "exames") for (const r of readingChecks(s, content)) if (!r.check) blockers.push(`Confira a leitura do exame "${r.title}".`);
    if (b.lines.length === 0 && b.def.key !== "capa") pendencies.push(`${t}: sem dado. No PDF sai só a linha 'não registrado'.`);
    if (b.stale) pendencies.push(`${t}: a fonte mudou depois da sua edição.`);
  }
  // o texto de um módulo desligado fica guardado junto: também não pode citar hipótese oculta
  for (const b of blocks) if (!b.on && b.hiddenHits.length) blockers.push(`${b.def.title} (desligado): o texto guardado cita uma hipótese oculta. Volte ao texto da fonte.`);
  if (on.every((b) => b.lines.length === 0)) blockers.push("O plano está vazio.");
  return { blockers, pendencies };
}

/**
 * Módulo ligado sem dado vai com `lines` vazio (vira uma linha no PDF). A composição vai também quando ficou desligada só por
 * falta de dado: a primeira página mostra os números como "não registrado".
 */
export function printedSections(blocks: readonly Block[]): PrintedSection[] {
  const missingBody = (b: Block) => b.def.key === "composicao" && !b.on && b.lines.length === 0 && b.edited == null && b.stateOn == null;
  return blocks.filter((b) => (b.on && (b.def.key !== "capa" || b.lines.length > 0)) || missingBody(b))
    .map((b) => ({ key: b.def.key, title: b.def.title, lines: b.lines, ...(b.edited ? { edited: true } : {}), ...(b.edited ? {} : b.marks) }));
}

/** Guarda a edição de um módulo; texto igual ao da fonte volta a seguir a fonte. */
export function editModule(content: PlanContent, block: Block, text: string | null, by: string | null, now: string): PlanContent {
  const prev = content.modules[block.def.key] ?? EMPTY_STATE;
  const same = text == null || split(text).join("\n") === block.auto.join("\n");
  const next: ModuleState = same
    ? { on: prev.on, text: null, base: null }
    : { on: prev.on, text, base: prev.text != null ? prev.base : mark(block.auto), by, at: now };
  return { ...content, modules: { ...content.modules, [block.def.key]: next } };
}

export const toggleModule = (content: PlanContent, key: ModuleKey, on: boolean): PlanContent =>
  ({ ...content, modules: { ...content.modules, [key]: { ...(content.modules[key] ?? EMPTY_STATE), on } } });

/** "Manter meu texto": aceita a fonte nova sem trocar o que foi escrito. */
export const keepEdited = (content: PlanContent, block: Block): PlanContent =>
  block.edited ? { ...content, modules: { ...content.modules, [block.def.key]: { ...block.edited, base: mark(block.auto) } } } : content;

export const checkReading = (content: PlanContent, docId: string, m: string, by: string | null, now: string): PlanContent =>
  ({ ...content, checks: { ...content.checks, [docId]: { mark: m, by, at: now } } });

export const toggleDiagnosis = (content: PlanContent, id: string, visible: boolean): PlanContent =>
  ({ ...content, visibleDx: visible ? [...content.visibleDx.filter((x) => x !== id), id] : content.visibleDx.filter((x) => x !== id) });

// ───────────────────────── rascunhos salvos
const V1_TO_MODULE: Record<string, ModuleKey> = { partida: "composicao", exames: "exames", condutas: "prioridades", treino: "treino", alimentacao: "alimentacao", suplementos: "suplementos", proximos: "cronograma" };
const OLD_MEASURE = /^(Peso registrado|IMC|Altura|Peso no período|Meta de peso|Objetivo):/;

/** Lê o JSON salvo. Rascunho do relatório de retorno (versão 1): o texto dele entra como editado, para nada se perder. */
export function normalizePlan(raw: unknown, s: PlanSource): PlanContent {
  const base = emptyContent(s.periodFrom);
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<PlanContent> & { sections?: unknown };
  if (r.version === 2) {
    return {
      ...base,
      periodFrom: typeof r.periodFrom === "string" ? r.periodFrom : base.periodFrom,
      modules: r.modules && typeof r.modules === "object" ? r.modules : {},
      visibleDx: Array.isArray(r.visibleDx) ? r.visibleDx.filter((x) => typeof x === "string") : [],
      checks: r.checks && typeof r.checks === "object" ? r.checks : {},
    };
  }
  if (!Array.isArray(r.sections)) return base;
  let out = base;
  for (const x of r.sections as Array<{ key?: string; text?: unknown; items?: unknown; include?: boolean }>) {
    const key = V1_TO_MODULE[x?.key ?? ""];
    if (!key) continue;
    const old = [...split(typeof x.text === "string" ? x.text : ""), ...(Array.isArray(x.items) ? x.items.flatMap((i) => (typeof i === "string" ? split(i) : [])) : [])]
      .filter((l) => key !== "composicao" || !OLD_MEASURE.test(l));
    const block = buildBlocks(s, out).find((b) => b.def.key === key)!;
    const extra = old.filter((l) => !block.auto.includes(l));
    if (extra.length === 0) continue;
    // o que a fonte dá hoje continua; o que só existia no rascunho vai depois, marcado como editado
    out = editModule(out, block, [...block.auto, ...extra].join("\n"), null, "");
    if (x.include === false) out = toggleModule(out, key, false);
  }
  return out;
}
