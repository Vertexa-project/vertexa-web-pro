// Diário alimentar (Quadro #2575). Puro. Os números vêm da RPC patient_food_diary (conta feita no servidor); aqui ficam os tipos e o texto para leigo.
export type MealSlot = "cafe" | "lanche_manha" | "almoco" | "lanche_tarde" | "jantar" | "ceia" | "outro";
export type EntrySource = "manual" | "estimativa_exemplo" | "ia";

export interface FoodItemRow { name: string; quantity_text?: string | null; kcal: number; protein_g: number; carb_g: number; fat_g: number }
export interface FoodEntryRow {
  id: string; meal_slot: MealSlot; eaten_time: string | null; note: string | null; photo_path: string | null; items: FoodItemRow[];
  kcal: number; protein_g: number; carb_g: number; fat_g: number; source: EntrySource; created_at: string;
}
export interface Macros { kcal: number; protein_g: number; carb_g: number; fat_g: number }
export interface DiaryDay {
  day: string; // yyyy-mm-dd
  plan: Macros & { meals_done: number; incomplete_meals: number; meals: { meal_id: string; name: string | null; time: string | null; option: number; kcal: number | null }[] };
  free: Macros & { count: number };
  total: Macros;
  entries: FoodEntryRow[];
}
export interface FoodDiary {
  has_plan: boolean; plan_title: string | null; notice: string; from: string; to: string;
  target: { kcal: number | null; protein_g: number | null; carb_g: number | null; fat_g: number | null } | null;
  days: DiaryDay[];
}

export const SLOT_LABEL: Record<MealSlot, string> = {
  cafe: "Café da manhã", lanche_manha: "Lanche da manhã", almoco: "Almoço", lanche_tarde: "Lanche da tarde", jantar: "Jantar", ceia: "Ceia", outro: "Outro horário",
};
export const SOURCE_LABEL: Record<EntrySource, string> = { manual: "Preenchido pelo paciente", estimativa_exemplo: "Estimativa de exemplo", ia: "Estimado por IA e conferido" };
export const PERIODS = [{ days: 7, label: "7 dias" }, { days: 14, label: "14 dias" }, { days: 30, label: "30 dias" }] as const;

const num = (v: number, d = 0) => v.toLocaleString("pt-BR", { maximumFractionDigits: d });
export const kcalText = (v: number): string => `≈ ${num(v)} kcal`;
export const gramsText = (v: number): string => `${num(v, 1)} g`;

/** Dia local yyyy-mm-dd de uma data (sem passar por UTC). */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function periodRange(days: number, today = new Date()): { from: string; to: string } {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1));
  return { from: dayKey(start), to: dayKey(today) };
}

/** "terça, 9 de dezembro" a partir de yyyy-mm-dd (sem fuso). */
export function dayLabel(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(y, m - 1, d).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  // Só a primeira letra maiúscula ("Quinta-feira, 10 de dezembro"); o CSS capitalize deixava "Quinta-Feira, 10 De Dezembro".
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export type DayStatus = "sem_meta" | "dentro" | "abaixo" | "acima";
/** Compara o total do dia com a meta de calorias da nutricionista; ±10% conta como dentro. */
export function dayStatus(totalKcal: number, targetKcal: number | null | undefined): DayStatus {
  if (targetKcal == null || targetKcal <= 0) return "sem_meta";
  if (totalKcal > targetKcal * 1.1) return "acima";
  if (totalKcal < targetKcal * 0.9) return "abaixo";
  return "dentro";
}
export function statusMessage(totalKcal: number, targetKcal: number | null | undefined): string {
  const s = dayStatus(totalKcal, targetKcal);
  if (s === "sem_meta") return "Sem meta de calorias definida no plano.";
  const diff = Math.round(Math.abs(totalKcal - (targetKcal as number)));
  if (s === "dentro") return `Dentro da meta de ${num(targetKcal as number)} kcal.`;
  return s === "acima" ? `${num(diff)} kcal acima da meta de ${num(targetKcal as number)} kcal.` : `${num(diff)} kcal abaixo da meta de ${num(targetKcal as number)} kcal.`;
}
export const SOURCE_NOTE_EXAMPLE = "Valor de exemplo (sem inteligência artificial): pode estar longe do real.";
