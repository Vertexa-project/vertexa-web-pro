// Duas sugestões de mobilidade (Quadro #3428, C08): saem SÓ da tabela fixa músculo → mobilidade (nunca da IA) e só com animação (GIF).
import type { ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";
import type { DocReadResult, ReadField } from "../../../supabase/functions/_shared/docread/types";

export interface MobilityMapRow { muscle: string; library_id: string; position: number }
export interface MobilityReview { muscle: string; library_ids: string[]; reviewed_by_name: string; reviewed_at: string }
export interface MobilityData { rows: MobilityMapRow[]; reviews: MobilityReview[] }
export interface MobilitySuggestion { item: ExerciseLibraryItem; muscle: string; review: MobilityReview | null }

export const NOT_REVIEWED = "Sugestão ainda não revisada pela médica.";

/** A revisão só vale se a tabela daquele músculo continua igual à que foi revisada. */
export function reviewOf(data: MobilityData, muscle: string): MobilityReview | null {
  const now = data.rows.filter((r) => r.muscle === muscle).map((r) => r.library_id).sort().join();
  return data.reviews.find((r) => r.muscle === muscle && [...r.library_ids].sort().join() === now) ?? null;
}

const isMobility = (i: ExerciseLibraryItem) => i.modality === "mobilidade" || i.modality === "equilibrio";

/** `muscles` = grupos do dia, do mais trabalhado ao menos. Primeiro a 1ª opção de cada músculo, depois a 2ª. */
export function suggestMobility(muscles: readonly string[], data: MobilityData, library: readonly ExerciseLibraryItem[], exclude: ReadonlySet<string> = new Set(), max = 2): MobilitySuggestion[] {
  const byId = new Map(library.map((i) => [i.id, i]));
  const out: MobilitySuggestion[] = [];
  for (const position of [1, 2]) {
    for (const muscle of new Set(muscles)) {
      if (out.length >= max) return out;
      const row = data.rows.find((r) => r.muscle === muscle && r.position === position);
      const item = row ? byId.get(row.library_id) : undefined;
      if (!item || !item.gifUrl || !isMobility(item) || exclude.has(item.id) || out.some((s) => s.item.id === item.id)) continue;
      out.push({ item, muscle, review: reviewOf(data, muscle) });
    }
  }
  return out;
}

/**
 * Treino ditado: acrescenta a cada dia de força as sugestões que faltam para 2 mobilidades, como itens "a conferir"
 * (o profissional confirma ou escolhe Não importar).
 */
export function appendMobility(result: DocReadResult, musclesOfDay: (groupId: string) => string[], data: MobilityData, library: readonly ExerciseLibraryItem[]): DocReadResult {
  const fields: ReadField[] = [...result.fields];
  for (const g of result.groups.filter((x) => x.id.startsWith("d"))) {
    const own = fields.filter((f) => f.group === g.id);
    const already = own.filter((f) => f.key.endsWith(".tipo") && f.value === "mobilidade").length;
    const muscles = musclesOfDay(g.id);
    if (already >= 2 || muscles.length === 0) continue;
    let next = own.reduce((a, f) => Math.max(a, Number(/\.e(\d+)\./.exec(f.key)?.[1] ?? -1) + 1), 0);
    for (const s of suggestMobility(muscles, data, library, new Set(), 2 - already)) {
      const k = `${g.id}.e${next++}`;
      const why = `Mobilidade sugerida pela tabela (${s.muscle}). ${s.review ? `Revisada por ${s.review.reviewed_by_name}.` : NOT_REVIEWED} Confira ou escolha Não importar.`;
      const base = { group: g.id, unit: null, required: false, options: null, page: null, source: "tabela de mobilidade", confidence: 0.95 };
      fields.push({ ...base, key: `${k}.tipo`, label: `${s.item.name} · tipo`, value: "mobilidade", uncertain: true, reason: why });
      fields.push({ ...base, key: `${k}.min`, label: `${s.item.name} · tempo`, unit: "min", value: "5", uncertain: false, reason: null });
    }
  }
  return { ...result, fields };
}
