// Edições puras do plano compartilhável (Quadro #3181): o editor só chama estas funções; cada uma devolve um plano novo.
import { mealEmojiFor, DEFAULT_GUIDANCE_EMOJI } from "./library";
import { defaultIdFactory } from "./splitPlan";
import { MAX_OPTIONS, OPTION_LETTERS } from "./types";
import type { Food, GuidanceModel, ShareGuidance, ShareItem, ShareMeal, ShareOption, SharePlan, ShareUnit } from "./types";

const newId = defaultIdFactory();

export const MAX_MEALS = 15;
export const MAX_GUIDANCES = 40;
export const MAX_ITEMS = 40;

function moveIn<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
}

const renumber = <T extends { ordem: number }>(list: T[]): T[] => list.map((x, i) => (x.ordem === i ? x : { ...x, ordem: i }));

// ───────── refeições
export function emptyItem(over: Partial<ShareItem> = {}): ShareItem {
  return { id: newId(), nome: "", alimento_id: null, quantidade: null, unidade: "g", medida_caseira: "", ...over };
}

export function addMeal(plan: SharePlan, nome = "Nova refeição"): SharePlan {
  if (plan.refeicoes.length >= MAX_MEALS) return plan;
  const m: ShareMeal = { id: newId(), nome, horario: "", emoji: mealEmojiFor(nome), ordem: plan.refeicoes.length, itens_comuns: [], opcoes: [{ letra: "A", nome: "", incluida: true, ordem: 0, itens: [] }] };
  return { ...plan, refeicoes: [...plan.refeicoes, m] };
}

export function updateMeal(plan: SharePlan, mealId: string, patch: Partial<Pick<ShareMeal, "nome" | "horario" | "emoji" | "aviso" | "extra">>): SharePlan {
  return { ...plan, refeicoes: plan.refeicoes.map((m) => (m.id === mealId ? { ...m, ...patch } : m)) };
}

export function removeMeal(plan: SharePlan, mealId: string): SharePlan {
  return {
    ...plan,
    refeicoes: renumber(plan.refeicoes.filter((m) => m.id !== mealId)),
    // orientação ligada à refeição apagada volta para "Na sua rotina"
    orientacoes: plan.orientacoes.map((g) => (g.refeicao_id === mealId ? { ...g, refeicao_id: null } : g)),
  };
}

export function moveMeal(plan: SharePlan, mealId: string, dir: -1 | 1): SharePlan {
  const ordered = [...plan.refeicoes].sort((a, b) => a.ordem - b.ordem);
  const i = ordered.findIndex((m) => m.id === mealId);
  return { ...plan, refeicoes: renumber(moveIn(ordered, i, i + dir)) };
}

// ───────── opções
function mapMeal(plan: SharePlan, mealId: string, fn: (m: ShareMeal) => ShareMeal): SharePlan {
  return { ...plan, refeicoes: plan.refeicoes.map((m) => (m.id === mealId ? fn(m) : m)) };
}

export function addOption(plan: SharePlan, mealId: string): SharePlan {
  return mapMeal(plan, mealId, (m) => {
    if (m.opcoes.length >= MAX_OPTIONS) return m;
    const used = new Set(m.opcoes.map((o) => o.letra));
    const letra = OPTION_LETTERS.find((l) => !used.has(l));
    if (!letra) return m;
    return { ...m, opcoes: [...m.opcoes, { letra, nome: "", incluida: true, ordem: m.opcoes.length, itens: [] }] };
  });
}

export function updateOption(plan: SharePlan, mealId: string, letra: string, patch: Partial<Pick<ShareOption, "nome" | "observacao" | "incluida">>): SharePlan {
  return mapMeal(plan, mealId, (m) => ({ ...m, opcoes: m.opcoes.map((o) => (o.letra === letra ? { ...o, ...patch } : o)) }));
}

/** Apaga a opção e reletra as restantes em A, B, C na ordem atual. */
export function removeOption(plan: SharePlan, mealId: string, letra: string): SharePlan {
  return mapMeal(plan, mealId, (m) => {
    const rest = [...m.opcoes].sort((a, b) => a.ordem - b.ordem).filter((o) => o.letra !== letra);
    return { ...m, opcoes: rest.map((o, i) => ({ ...o, letra: OPTION_LETTERS[i], ordem: i })) };
  });
}

/** Troca a ordem de duas opções; as letras seguem a nova ordem (A é sempre a primeira). */
export function moveOption(plan: SharePlan, mealId: string, letra: string, dir: -1 | 1): SharePlan {
  return mapMeal(plan, mealId, (m) => {
    const ordered = [...m.opcoes].sort((a, b) => a.ordem - b.ordem);
    const i = ordered.findIndex((o) => o.letra === letra);
    return { ...m, opcoes: moveIn(ordered, i, i + dir).map((o, k) => ({ ...o, letra: OPTION_LETTERS[k], ordem: k })) };
  });
}

// ───────── itens (opção ou "Em todas" quando letra = null)
function mapItems(plan: SharePlan, mealId: string, letra: string | null, fn: (items: ShareItem[]) => ShareItem[]): SharePlan {
  return mapMeal(plan, mealId, (m) =>
    letra === null ? { ...m, itens_comuns: fn(m.itens_comuns) } : { ...m, opcoes: m.opcoes.map((o) => (o.letra === letra ? { ...o, itens: fn(o.itens) } : o)) },
  );
}

export function addItem(plan: SharePlan, mealId: string, letra: string | null, item: ShareItem = emptyItem()): SharePlan {
  return mapItems(plan, mealId, letra, (items) => (items.length >= MAX_ITEMS ? items : [...items, item]));
}

export function updateItem(plan: SharePlan, mealId: string, letra: string | null, itemId: string, patch: Partial<Omit<ShareItem, "id">>): SharePlan {
  return mapItems(plan, mealId, letra, (items) => items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)));
}

export function removeItem(plan: SharePlan, mealId: string, letra: string | null, itemId: string): SharePlan {
  return mapItems(plan, mealId, letra, (items) => items.filter((it) => it.id !== itemId));
}

/**
 * Medida caseira padrão do alimento ("1 unidade pequena (80 g)") só quando a quantidade do item BATE com ela.
 * Quantidade diferente: recalcula em meias unidades ("≈ 1½ unidade pequena") quando cabe; senão vazio, para o profissional escrever.
 */
export function householdFor(item: Pick<ShareItem, "quantidade" | "unidade">, food: Food): string {
  const def = (food.household_default ?? "").trim();
  const gpu = food.grams_per_unit != null && food.grams_per_unit > 0 ? food.grams_per_unit : null;
  if (!def || item.quantidade == null || !gpu) return "";
  const grams = item.unidade === "un" ? item.quantidade * gpu : item.quantidade;
  const m = /^(\d+(?:[.,]\d+)?)\s+(.+?)(?:\s*\([^)]*\))?$/.exec(def);
  if (!m) return "";
  const count = Number(m[1].replace(",", "."));
  if (!(count > 0)) return "";
  if (Math.abs(grams - count * gpu) <= Math.max(0.5, count * gpu * 0.01)) return def;
  // recalcula só quando a medida padrão é UMA unidade (singular) e o resultado fica em ½ ou 1½
  if (count !== 1) return "";
  const half = Math.round((grams / gpu) * 2) / 2;
  if (half !== 0.5 && half !== 1.5) return "";
  return `≈ ${half === 0.5 ? "½" : "1½"} ${m[2]}`;
}

/** Liga o item a um alimento da base: o nome vem do cadastro; unidade e medida caseira só se a quantidade combinar (ver householdFor). */
export function linkItemToFood(item: ShareItem, food: Food): ShareItem {
  const unit: ShareUnit = food.base_unit;
  const next = { ...item, unidade: item.quantidade == null ? unit : item.unidade };
  return {
    ...next,
    alimento_id: food.id,
    nome: food.name,
    medida_caseira: item.medida_caseira.trim() ? item.medida_caseira : householdFor(next, food),
  };
}

/** Novo item a partir de um alimento da base (100 g/ml ou 1 unidade quando há peso por unidade). */
export function itemFromFood(food: Food): ShareItem {
  const hasUnit = food.grams_per_unit != null;
  return linkItemToFood(emptyItem({ quantidade: hasUnit ? 1 : 100, unidade: hasUnit ? "un" : food.base_unit }), food);
}

// ───────── plano
export function updatePlanFields(plan: SharePlan, patch: Partial<Pick<SharePlan, "paciente_nome" | "saudacao" | "faixa_kcal_min" | "faixa_kcal_max">>): SharePlan {
  return { ...plan, ...patch };
}

export function updateFooter(plan: SharePlan, patch: Partial<SharePlan["rodape"]>): SharePlan {
  return { ...plan, rodape: { ...plan.rodape, ...patch } };
}

// ───────── orientações
export function addGuidance(plan: SharePlan, g: Partial<Omit<ShareGuidance, "id" | "ordem">> = {}): SharePlan {
  if (plan.orientacoes.length >= MAX_GUIDANCES) return plan;
  return { ...plan, orientacoes: [...plan.orientacoes, { id: newId(), emoji: DEFAULT_GUIDANCE_EMOJI, titulo: "", texto: "", refeicao_id: null, ...g, ordem: plan.orientacoes.length }] };
}

export function updateGuidance(plan: SharePlan, id: string, patch: Partial<Omit<ShareGuidance, "id" | "ordem">>): SharePlan {
  return { ...plan, orientacoes: plan.orientacoes.map((g) => (g.id === id ? { ...g, ...patch } : g)) };
}

export function removeGuidance(plan: SharePlan, id: string): SharePlan {
  return { ...plan, orientacoes: renumber([...plan.orientacoes].sort((a, b) => a.ordem - b.ordem).filter((g) => g.id !== id)) };
}

export function moveGuidance(plan: SharePlan, id: string, dir: -1 | 1): SharePlan {
  const ordered = [...plan.orientacoes].sort((a, b) => a.ordem - b.ordem);
  const i = ordered.findIndex((g) => g.id === id);
  return { ...plan, orientacoes: renumber(moveIn(ordered, i, i + dir)) };
}

/** Arrastar: leva a orientação `id` para a posição da orientação `overId`. */
export function reorderGuidance(plan: SharePlan, id: string, overId: string): SharePlan {
  const ordered = [...plan.orientacoes].sort((a, b) => a.ordem - b.ordem);
  return { ...plan, orientacoes: renumber(moveIn(ordered, ordered.findIndex((g) => g.id === id), ordered.findIndex((g) => g.id === overId))) };
}

/** Aplica um modelo: acrescenta as orientações dele ao fim (o texto continua editável; título repetido não duplica). */
export function applyGuidanceModel(plan: SharePlan, model: Pick<GuidanceModel, "orientations">): SharePlan {
  const have = new Set(plan.orientacoes.map((g) => g.titulo.trim().toLowerCase()));
  let next = plan;
  for (const o of model.orientations) {
    if (have.has(o.titulo.trim().toLowerCase())) continue;
    next = addGuidance(next, { emoji: o.emoji, titulo: o.titulo, texto: o.texto });
  }
  return next;
}

/** Orientações atuais no formato do modelo salvo (sem a ligação a refeição). */
export function guidanceToModel(plan: SharePlan): GuidanceModel["orientations"] {
  return [...plan.orientacoes].sort((a, b) => a.ordem - b.ordem).filter((g) => g.titulo.trim()).map((g) => ({ emoji: g.emoji, titulo: g.titulo.trim(), texto: g.texto }));
}

/** Texto entre colchetes do modelo ("Beba [X] L") ainda não preenchido pelo profissional. */
export function unfilledPlaceholders(plan: SharePlan): string[] {
  return plan.orientacoes.filter((g) => /\[[^\]]*\]/.test(`${g.titulo} ${g.texto}`)).map((g) => g.titulo || "Orientação");
}
