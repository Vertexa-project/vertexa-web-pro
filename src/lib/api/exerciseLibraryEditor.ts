import { supabase } from "@/lib/supabase";
import { EXERCISE_LIBRARY_COLUMNS, mapExerciseLibraryRow, type ExerciseLibraryRow } from "@/lib/api/exerciseLibrary";
import { isMuscleGroup, EQUIPMENT_CHIPS, type EditorItem, type EquipmentPt, type SetEntry } from "@/lib/domain/workoutEditor";

// Biblioteca do editor de treino (Quadro #2694): as colunas de sempre + as da migração 20261209235000. Uma leitura só (~150 itens), sem N+1.
interface EditorRow extends ExerciseLibraryRow {
  clinic_id: string | null;
  muscle_primary_pt: string | null;
  equipment_pt: string | null;
  default_sets: SetEntry[] | null;
  default_rest_s: number | null;
  default_rir: string | null;
  is_compound: boolean | null;
  swap_pattern: string | null;
  suggest_rank: number | null;
}
const COLUMNS = `${EXERCISE_LIBRARY_COLUMNS}, clinic_id, muscle_primary_pt, equipment_pt, default_sets, default_rest_s, default_rir, is_compound, swap_pattern, suggest_rank`;

export function mapEditorRow(r: EditorRow): EditorItem {
  return {
    ...mapExerciseLibraryRow(r),
    group: isMuscleGroup(r.muscle_primary_pt) ? r.muscle_primary_pt : null,
    equipmentPt: (EQUIPMENT_CHIPS as readonly string[]).includes(r.equipment_pt ?? "") ? (r.equipment_pt as EquipmentPt) : null,
    defaultSets: r.default_sets ?? null,
    defaultRestS: r.default_rest_s ?? null,
    defaultRir: r.default_rir ?? null,
    isCompound: r.is_compound ?? false,
    clinicId: r.clinic_id ?? null,
    swapPattern: r.swap_pattern ?? null,
    suggestRank: r.suggest_rank ?? null,
  };
}

export async function listEditorLibrary(): Promise<EditorItem[]> {
  const { data, error } = await supabase.from("exercise_library").select(COLUMNS).order("group_order", { ascending: true }).order("sort_order", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as unknown as EditorRow[]).map(mapEditorRow);
}

export interface NewClinicExercise { name: string; group: string | null; equipment: string | null }
export interface ClinicExerciseResult { index: number; id: string; name: string; created: boolean }

/** Quadro #2705: cria na biblioteca da clínica, numa ida só (RPC em lote); o que já existe volta com created=false, sem duplicar. */
export async function addClinicExercises(items: NewClinicExercise[]): Promise<ClinicExerciseResult[]> {
  const { data, error } = await supabase.rpc("exercise_library_add_clinic_many", { p_items: items });
  if (error) throw error;
  return (data ?? []) as unknown as ClinicExerciseResult[];
}
