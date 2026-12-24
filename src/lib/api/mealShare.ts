// Acesso ao banco do plano alimentar compartilhável (Quadro #3181): base de alimentos, rascunho por paciente e modelos de orientação.
import { supabase } from "@/lib/supabase";
import type { StructuredItem } from "@/lib/domain/mealShare/splitPlan";
import type { Food, GuidanceModel, SharePlan } from "@/lib/domain/mealShare/types";

const FOOD_COLS = "id, name, source, taco_name, category, brand, emoji, household_default, grams_per_unit, base_unit, kcal_100, protein_100, carb_100, fat_100, name_norm";
const PAGE = 1000;

const num = (v: unknown): number | null => (v == null ? null : Number(v));

function toFood(r: Record<string, unknown>): Food {
  return {
    id: String(r.id),
    name: String(r.name),
    source: r.source as Food["source"],
    taco_name: (r.taco_name as string | null) ?? null,
    category: (r.category as string | null) ?? null,
    brand: (r.brand as string | null) ?? null,
    emoji: (r.emoji as string | null) ?? null,
    household_default: (r.household_default as string | null) ?? null,
    grams_per_unit: num(r.grams_per_unit),
    base_unit: r.base_unit === "ml" ? "ml" : "g",
    kcal_100: num(r.kcal_100),
    protein_100: num(r.protein_100),
    carb_100: num(r.carb_100),
    fat_100: num(r.fat_100),
    name_norm: String(r.name_norm ?? ""),
  };
}

/** Base de alimentos visível à clínica (TACO + biblioteca + rótulos da clínica; a RLS filtra). Pagina de 1.000 em 1.000. */
export async function listFoods(): Promise<Food[]> {
  const out: Food[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from("food_catalog").select(FOOD_COLS).eq("active", true).order("name").range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as unknown as Record<string, unknown>[];
    out.push(...rows.map(toFood));
    if (rows.length < PAGE) break;
  }
  return out;
}

export interface LabelFoodInput {
  clinicId: string;
  name: string;
  brand: string | null;
  emoji: string | null;
  baseUnit: "g" | "ml";
  gramsPerUnit: number | null;
  householdDefault: string | null;
  kcal: number;
  protein: number;
  carb: number;
  fat: number;
}

/** Cadastra um produto de marca pelo rótulo (valores por 100 g/ml), só da clínica. */
export async function createLabelFood(i: LabelFoodInput): Promise<Food> {
  const { data, error } = await supabase
    .from("food_catalog")
    .insert({ clinic_id: i.clinicId, source: "rotulo", name: i.name.trim(), brand: i.brand?.trim() || null, emoji: i.emoji, base_unit: i.baseUnit, grams_per_unit: i.gramsPerUnit, household_default: i.householdDefault, kcal_100: i.kcal, protein_100: i.protein, carb_100: i.carb, fat_100: i.fat })
    .select(FOOD_COLS)
    .single();
  if (error) throw error;
  return toFood(data as unknown as Record<string, unknown>);
}

export interface MealShareDraft {
  id: string;
  data: SharePlan;
  updated_at: string;
  exported_at: string | null;
}

export async function getMealShareDraft(patientId: string): Promise<MealShareDraft | null> {
  const { data, error } = await supabase.from("meal_share_plans").select("id, data, updated_at, exported_at").eq("patient_id", patientId).maybeSingle();
  if (error) throw error;
  return (data as unknown as MealShareDraft | null) ?? null;
}

/** Um rascunho por paciente: cria ou atualiza. */
export async function saveMealShareDraft(patientId: string, plan: SharePlan): Promise<void> {
  const { error } = await supabase.from("meal_share_plans").upsert({ patient_id: patientId, data: plan }, { onConflict: "patient_id" });
  if (error) throw error;
}

export type ExportChannel = "download" | "share" | "whatsapp";

/** Registra a última exportação (o rascunho precisa existir). Não entrega nada ao app do paciente. */
export async function markMealShareExported(patientId: string, channel: ExportChannel): Promise<void> {
  const { error } = await supabase.from("meal_share_plans").update({ exported_at: new Date().toISOString(), export_channel: channel }).eq("patient_id", patientId);
  if (error) throw error;
}

export async function listGuidanceModels(): Promise<GuidanceModel[]> {
  const { data, error } = await supabase.from("meal_guidance_models").select("id, name, orientations, is_seed").order("is_seed", { ascending: false }).order("name");
  if (error) throw error;
  return (data ?? []) as unknown as GuidanceModel[];
}

export async function saveGuidanceModel(clinicId: string, name: string, orientations: GuidanceModel["orientations"]): Promise<void> {
  // mesmo nome (sem diferenciar maiúsculas) atualiza o modelo existente da clínica
  const { data: existing, error: e1 } = await supabase.from("meal_guidance_models").select("id, name").eq("clinic_id", clinicId);
  if (e1) throw e1;
  const hit = ((existing ?? []) as Array<{ id: string; name: string }>).find((m) => m.name.trim().toLowerCase() === name.trim().toLowerCase());
  const { error } = hit
    ? await supabase.from("meal_guidance_models").update({ name: name.trim(), orientations }).eq("id", hit.id)
    : await supabase.from("meal_guidance_models").insert({ clinic_id: clinicId, name: name.trim(), orientations });
  if (error) throw error;
}

export async function deleteGuidanceModel(id: string): Promise<void> {
  const { error } = await supabase.from("meal_guidance_models").delete().eq("id", id);
  if (error) throw error;
}

/** Itens estruturados do plano ativo (meal_option_items: quantidade, unidade, g por unidade), por refeição e opção. Só equipe clínica lê (RLS). */
export async function listMealOptionItems(mealIds: string[]): Promise<Record<string, Record<number, StructuredItem[]>>> {
  const out: Record<string, Record<number, StructuredItem[]>> = {};
  if (mealIds.length === 0) return out;
  const { data, error } = await supabase.from("meal_option_items").select("meal_id, option_index, position, name, quantity, unit, grams_per_unit, source").in("meal_id", mealIds).order("option_index").order("position");
  if (error) throw error;
  for (const r of (data ?? []) as unknown as Array<Record<string, unknown>>) {
    const byOpt = (out[String(r.meal_id)] ??= {});
    (byOpt[Number(r.option_index)] ??= []).push({ name: String(r.name), quantity: num(r.quantity), unit: (r.unit as string | null) ?? null, grams_per_unit: num(r.grams_per_unit), source: (r.source as string | null) ?? null });
  }
  return out;
}
