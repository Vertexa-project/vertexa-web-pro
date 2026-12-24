// Modelo de exibição do PDF (Quadro #3181): tudo já calculado e formatado. O PDF e a prévia só desenham isto.
// Arredonda SÓ aqui, na exibição.
import { energyComplete, energyGap } from "../planEnergy";
import { calcItem, firstOption, macroPercents, optionTotal, type FoodIndex } from "./calc";
import { stripUnsupportedEmoji as clean, supportedEmoji } from "./emojiSet";
import { dayEnergy, macrosMatch, optionEnergy } from "./savedKcal";
import type { SourceMeal } from "./splitPlan";
import type { ShareItem, ShareMeal, SharePlan } from "./types";

export const fmt0 = (n: number): string => Math.round(n).toLocaleString("pt-BR");
export const fmtQty = (n: number): string => (Number.isInteger(n) ? n.toLocaleString("pt-BR") : (Math.round(n * 10) / 10).toLocaleString("pt-BR"));

export interface ViewItem {
  id: string;
  emoji: string | null;
  nome: string;
  /** Medida caseira (ou "2 un." quando só há a quantidade em unidades). */
  medida: string;
  /** "50 g", "150 ml" ou "2 un."; vazio sem quantidade. */
  porcao: string;
  /** "150 kcal"; nulo quando o alimento não tem cadastro ou valores (mostra só a porção). */
  kcal: string | null;
}

export interface ViewOption {
  letra: string;
  nome: string;
  observacao: string;
  kcal: string | null;
  macros: string | null;
  itens: ViewItem[];
}

export interface ViewMeal {
  id: string;
  nome: string;
  emoji: string;
  horario: string;
  opcoesLabel: string;
  /** Letra da opção que dá as calorias da refeição: A ou, sem ela no PDF, a primeira incluída. */
  letraA: string;
  kcalA: string | null;
  /** "parcial" quando o número soma só parte dos alimentos; vazio quando é o total. */
  kcalANota: string;
  proteinaA: string | null;
  opcoes: ViewOption[];
  comuns: ViewItem[];
  comunsKcal: string | null;
  aviso: string;
  orientacoes: Array<{ id: string; emoji: string; titulo: string; texto: string }>;
  extra: boolean;
}

export interface ViewPlan {
  paciente: string;
  saudacao: string;
  faixa: string | null;
  kcalDia: string | null;
  /** Ressalva mostrada junto do total do dia ("parcial" ou "3 de 4 refeições com calorias"). */
  kcalNota: string;
  /** Falso quando alguma refeição saiu sem a opção A: o texto do dia fala na primeira opção. */
  todasA: boolean;
  /** Fração 0..1 de cada macro na energia (para o anel). */
  macros: { proteina: { g: string; pct: string; frac: number }; carbo: { g: string; pct: string; frac: number }; gordura: { g: string; pct: string; frac: number } } | null;
  semCalculo: boolean;
  /** Texto da fonte dos valores (TACO e/ou rótulo), conforme os alimentos que entraram na conta. */
  fonte: string;
  refeicoes: ViewMeal[];
  extras: ViewMeal[];
  rotina: Array<{ id: string; emoji: string; titulo: string; texto: string }>;
  rodape: { nome: string; registro: string };
}

const guidanceView = ({ id, emoji, titulo, texto }: { id: string; emoji: string; titulo: string; texto: string }) => ({ id, emoji: supportedEmoji(emoji), titulo: clean(titulo), texto: clean(texto) });

function viewItem(it: ShareItem, foods: FoodIndex): ViewItem {
  const c = calcItem(it, foods);
  const food = it.alimento_id ? foods.get(it.alimento_id) : undefined;
  const porcao = c.grams != null && it.unidade === "un" ? `${fmtQty(c.grams)} ${food?.base_unit ?? "g"}` : it.quantidade != null ? `${fmtQty(it.quantidade)} ${it.unidade === "un" ? "un." : it.unidade}` : "";
  const medida = it.medida_caseira.trim() || (it.unidade === "un" && it.quantidade != null ? `${fmtQty(it.quantidade)} ${it.quantidade === 1 ? "unidade" : "unidades"}` : "");
  return { id: it.id, emoji: supportedEmoji(food?.emoji) || null, nome: clean(it.nome), medida: clean(medida), porcao, kcal: c.macros ? `${fmt0(c.macros.kcal)} kcal` : null };
}

function viewMeal(m: ShareMeal, plan: SharePlan, foods: FoodIndex, source: SourceMeal | undefined): ViewMeal {
  const incl = [...m.opcoes].filter((o) => o.incluida).sort((a, b) => a.ordem - b.ordem);
  const a = firstOption(m);
  const ta = a ? optionTotal(m, a, foods) : null;
  const comunsSum = m.itens_comuns.length ? m.itens_comuns.reduce((acc, it) => acc + (calcItem(it, foods).macros?.kcal ?? 0), 0) : 0;
  const comunsCounted = m.itens_comuns.some((it) => calcItem(it, foods).macros);
  const comunsPartial = m.itens_comuns.some((it) => !calcItem(it, foods).macros);
  // é a mesma conta do total do dia: a primeira opção incluída, com a soma parcial quando falta dado de algum alimento
  const eA = a ? optionEnergy(m, a, source, foods) : null;
  const savedA = eA && !eA.partial ? eA.kcal : null;
  const macrosOk = (t: { macros: { kcal: number }; counted: number; skipped: number }, kcal: number | null) => t.counted > 0 && (kcal == null || macrosMatch(t.macros.kcal, t.skipped, kcal));
  return {
    id: m.id,
    nome: clean(m.nome),
    emoji: supportedEmoji(m.emoji),
    horario: m.horario,
    opcoesLabel: incl.length === 1 ? "1 opção" : `${incl.length} opções`,
    letraA: a?.letra ?? "A",
    kcalA: eA ? fmt0(eA.kcal) : ta && ta.counted > 0 ? fmt0(ta.macros.kcal) : null,
    kcalANota: eA?.partial || (!eA && ta && ta.counted > 0 && ta.skipped > 0) ? "parcial" : "",
    proteinaA: ta && macrosOk(ta, savedA) ? fmt0(ta.macros.protein) : null,
    opcoes: incl.map((o) => {
      const t = optionTotal(m, o, foods);
      const e = optionEnergy(m, o, source, foods);
      return {
        letra: o.letra,
        nome: clean(o.nome),
        observacao: clean(o.observacao ?? ""),
        kcal: e ? `${fmt0(e.kcal)} kcal${e.partial ? " (parcial)" : ""}` : t.counted > 0 ? `${fmt0(t.macros.kcal)} kcal${t.skipped > 0 ? " (parcial)" : ""}` : null,
        macros: macrosOk(t, e && !e.partial ? e.kcal : null) ? `P ${fmt0(t.macros.protein)} g · C ${fmt0(t.macros.carb)} g · G ${fmt0(t.macros.fat)} g` : null,
        itens: o.itens.map((it) => viewItem(it, foods)),
      };
    }),
    comuns: m.itens_comuns.map((it) => viewItem(it, foods)),
    comunsKcal: comunsCounted ? `${fmt0(comunsSum)} kcal${comunsPartial ? " (parcial)" : ""}` : null,
    aviso: clean(m.aviso ?? ""),
    orientacoes: plan.orientacoes.filter((g) => g.refeicao_id === m.id).sort((x, y) => x.ordem - y.ordem).map(guidanceView),
    extra: Boolean(m.extra),
  };
}

/** "Calorias e macronutrientes estimados pela tabela TACO e pelos rótulos dos produtos. Valores aproximados." conforme o que entrou na conta. */
export function sourceText(plan: SharePlan, foods: FoodIndex): string {
  let taco = false;
  let rot = false;
  for (const m of plan.refeicoes) {
    const items = [...m.itens_comuns, ...m.opcoes.filter((o) => o.incluida).flatMap((o) => o.itens)];
    for (const it of items) {
      const food = it.alimento_id ? foods.get(it.alimento_id) : undefined;
      if (!food || !calcItem(it, foods).macros) continue;
      if (food.source === "rotulo") rot = true;
      else taco = true;
    }
  }
  if (taco && rot) return "Calorias e macronutrientes estimados pela tabela TACO e pelos rótulos dos produtos. Valores aproximados.";
  if (rot) return "Calorias e macronutrientes estimados pelos rótulos dos produtos. Valores aproximados.";
  if (taco) return "Calorias e macronutrientes estimados pela tabela TACO. Valores aproximados.";
  return "Este plano não traz valores nutricionais calculados; as porções são as indicadas pelo profissional.";
}

export function buildView(plan: SharePlan, foods: FoodIndex, saved: SourceMeal[] = []): ViewPlan {
  const { matched, energy, computed: day } = dayEnergy(plan, foods, saved);
  const total = energy.total;
  const complete = energyComplete(energy);
  const macrosDay = day.counted > 0 && (total == null || (complete && macrosMatch(day.macros.kcal, day.skipped, total)));
  const pct = macrosDay ? macroPercents(day.macros) : null;
  const e = day.macros.protein * 4 + day.macros.carb * 4 + day.macros.fat * 9;
  const meals = [...plan.refeicoes].sort((a, b) => a.ordem - b.ordem).map((m) => viewMeal(m, plan, foods, matched.get(m.id)));
  const { faixa_kcal_min: min, faixa_kcal_max: max } = plan;
  const faixa = min != null && max != null ? `${fmt0(min)} a ${fmt0(max)}` : min != null || max != null ? fmt0((min ?? max) as number) : null;
  return {
    paciente: clean(plan.paciente_nome),
    saudacao: clean(plan.saudacao),
    faixa,
    kcalDia: total != null ? `${complete ? "" : "≈ "}${fmt0(total)}` : day.counted > 0 ? fmt0(day.macros.kcal) : null,
    kcalNota: total != null ? energyGap(energy) : day.counted > 0 && day.skipped > 0 ? "parcial" : "",
    todasA: meals.every((m) => m.letraA === "A"),
    macros: pct
      ? {
          proteina: { g: fmt0(day.macros.protein), pct: fmt0(pct.protein), frac: (day.macros.protein * 4) / e },
          carbo: { g: fmt0(day.macros.carb), pct: fmt0(pct.carb), frac: (day.macros.carb * 4) / e },
          gordura: { g: fmt0(day.macros.fat), pct: fmt0(pct.fat), frac: (day.macros.fat * 9) / e },
        }
      : null,
    semCalculo: day.counted === 0 && total == null,
    fonte: total != null
      ? `Calorias do dia e das refeições conforme o plano do profissional.${day.counted > 0 ? " Os valores por alimento são estimativas (tabela TACO e rótulos) e podem não somar o total." : ""}`
      : day.skipped > 0 && day.counted > 0 ? `Total parcial: ${day.skipped} ${day.skipped === 1 ? "alimento sem valor nutricional" : "alimentos sem valor nutricional"}. ${sourceText(plan, foods)}` : sourceText(plan, foods),
    refeicoes: meals.filter((m) => !m.extra),
    extras: meals.filter((m) => m.extra),
    rotina: plan.orientacoes.filter((g) => g.refeicao_id == null || !plan.refeicoes.some((m) => m.id === g.refeicao_id)).sort((x, y) => x.ordem - y.ordem).map(guidanceView),
    rodape: { nome: clean(plan.rodape.profissional_nome), registro: clean(plan.rodape.registro) },
  };
}
