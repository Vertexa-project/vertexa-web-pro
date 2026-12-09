// Sugestão de exercícios pelo nome do treino (Quadro #2695, Fase 1.5). Regra, não IA: instantânea, sem custo e sempre o mesmo resultado. PURO.
import { normalizeExerciseName } from "@/lib/domain/exerciseLibrary";
import { isMuscleGroup, type EditorItem, type MuscleGroupPt } from "@/lib/domain/workoutEditor";

export interface Keyword { keyword: string; groups: MuscleGroupPt[] }

/** Limites do PDF: 6 a 8 exercícios; 1 grupo até 6, 2 grupos até 4 de cada, 3 ou mais até 3 de cada. */
export const SUGGEST_MAX_TOTAL = 8;
export const perGroupLimit = (groups: number): number => (groups <= 1 ? 6 : groups === 2 ? 4 : 3);

/** Linhas da tabela muscle_keywords → palavras válidas (descarta grupo fora dos 11). */
export function keywordsFromRows(rows: { keyword: string; groups: string[] }[] | null | undefined): Keyword[] {
  return (rows ?? []).map((r) => ({ keyword: normalizeExerciseName(r.keyword), groups: r.groups.filter(isMuscleGroup) })).filter((k) => k.keyword && k.groups.length > 0);
}

/**
 * Grupos que o nome do treino cita, na ordem em que aparecem, sem repetir. Sem acento e sem maiúscula; reconhece frases de até 3 palavras
 * ("posterior de coxa" vale como um termo e não deixa "coxa" valer de novo). Nome sem grupo reconhecido = lista vazia = a caixa não aparece.
 */
export function detectGroups(name: string, keywords: readonly Keyword[]): MuscleGroupPt[] {
  const map = new Map(keywords.map((k) => [k.keyword, k.groups]));
  const maxWords = keywords.reduce((m, k) => Math.max(m, k.keyword.split(" ").length), 1);
  const words = normalizeExerciseName(name).split(/[^a-z]+/).filter(Boolean);
  const out: MuscleGroupPt[] = [];
  for (let i = 0; i < words.length; ) {
    let hit: MuscleGroupPt[] | undefined;
    let len = Math.min(maxWords, words.length - i);
    for (; len >= 1; len--) { hit = map.get(words.slice(i, i + len).join(" ")); if (hit) break; }
    if (hit) { for (const g of hit) if (!out.includes(g)) out.push(g); i += len; } else i += 1;
  }
  return out;
}

export interface Suggestion { item: EditorItem; group: MuscleGroupPt; fromHistory: boolean }
export type UsageMap = ReadonlyMap<string, number>;

/** Escolhe por grupo (histórico do profissional primeiro, depois o padrão Vertexa por suggest_rank) e mostra o multiarticular antes do isolado. */
export function suggestExercises(groups: readonly MuscleGroupPt[], library: readonly EditorItem[], history: UsageMap = new Map()): Suggestion[] {
  const cap = perGroupLimit(groups.length);
  const per = groups.map((g) => {
    const picked = library
      .filter((i) => i.group === g && i.clinicId == null && i.suggestRank != null)
      .map((i) => ({ i, uses: history.get(i.id) ?? 0 }))
      .sort((a, b) => Number(b.uses > 0) - Number(a.uses > 0) || b.uses - a.uses || (a.i.suggestRank as number) - (b.i.suggestRank as number) || a.i.name.localeCompare(b.i.name))
      .slice(0, cap);
    return picked.map((p, idx) => ({ ...p, idx }));
  });
  // passou de 8: tira, um a um, o último (menos prioritário) do grupo que tem mais itens (empate: o último grupo)
  let total = per.reduce((n, l) => n + l.length, 0);
  while (total > SUGGEST_MAX_TOTAL) {
    let at = -1;
    per.forEach((l, i) => { if (l.length > 0 && (at < 0 || l.length >= per[at].length)) at = i; });
    const l = per[at];
    const worst = l.reduce((w, x) => (x.idx > w.idx ? x : w), l[0]);
    per[at] = l.filter((x) => x !== worst);
    total -= 1;
  }
  return per.flatMap((l, gi) =>
    [...l].sort((a, b) => Number(b.i.isCompound) - Number(a.i.isCompound) || a.idx - b.idx).map((p): Suggestion => ({ item: p.i, group: groups[gi], fromHistory: p.uses > 0 })),
  );
}

/** O que já está no treino não aparece na sugestão. */
export const withoutInWorkout = (list: readonly Suggestion[], inWorkout: ReadonlySet<string>): Suggestion[] => list.filter((s) => !inWorkout.has(s.item.id));

/**
 * "Trocar": só o mesmo padrão de movimento, fora do treino e fora da própria sugestão; prefere outro equipamento (depois o mesmo grupo, o que o profissional mais usa e a ordem do padrão).
 */
export function alternativesFor(item: EditorItem, library: readonly EditorItem[], opts: { inWorkout: ReadonlySet<string>; shown: ReadonlySet<string>; history?: UsageMap; limit?: number }): EditorItem[] {
  if (!item.swapPattern) return [];
  const h = opts.history ?? new Map<string, number>();
  return library
    .filter((i) => i.id !== item.id && i.swapPattern === item.swapPattern && i.clinicId == null && !opts.inWorkout.has(i.id) && !opts.shown.has(i.id))
    .sort((a, b) =>
      Number(b.equipmentPt !== item.equipmentPt) - Number(a.equipmentPt !== item.equipmentPt) || Number(b.group === item.group) - Number(a.group === item.group) ||
      (h.get(b.id) ?? 0) - (h.get(a.id) ?? 0) || (a.suggestRank ?? 999) - (b.suggestRank ?? 999) || a.name.localeCompare(b.name))
    .slice(0, opts.limit ?? 6);
}

export const PATTERN_LABEL: Record<string, string> = {
  empurrar_horizontal: "Empurrar horizontal", empurrar_inclinado: "Empurrar inclinado", empurrar_vertical: "Empurrar vertical", puxar_horizontal: "Puxar horizontal", puxar_vertical: "Puxar vertical",
  agachar: "Agachar", dobrar_quadril: "Dobrar o quadril", extensao_quadril: "Extensão de quadril", flexao_joelho: "Flexão de joelho", extensao_joelho: "Extensão de joelho",
  flexao_cotovelo: "Flexão de cotovelo", extensao_cotovelo: "Extensão de cotovelo", abducao_ombro: "Abdução de ombro", abducao_horizontal_ombro: "Abdução horizontal", aducao_ombro: "Adução de ombro",
  abducao_quadril: "Abdução de quadril", flexao_plantar: "Flexão plantar", core: "Core", mobilidade: "Mobilidade", equilibrio: "Equilíbrio", cardio: "Cardio",
};
