import { supabase } from "@/lib/supabase";
import { exerciseMediaUrl, type ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";
import type { ClassificationStatus, Equipment, MobilityRegion, Modality, MovementPattern } from "@/lib/domain/exerciseTaxonomy";
import type { MuscleKey } from "@/lib/domain/muscles";

export interface ExerciseLibraryRow {
  id: string;
  name: string;
  group_key: string;
  group_label: string;
  group_order: number;
  sort_order: number;
  aliases: string[] | null;
  muscle_groups: string[] | null;
  media_webp: string | null;
  media_gif: string | null;
  modality: Modality | null;
  primary_muscle: MuscleKey | null;
  secondary_muscles: MuscleKey[] | null;
  equipment: Equipment | null;
  movement_pattern: MovementPattern | null;
  mobility_regions: MobilityRegion[] | null;
  classification_version: number;
  classification_status: ClassificationStatus;
}

export const EXERCISE_LIBRARY_COLUMNS =
  "id, name, group_key, group_label, group_order, sort_order, aliases, muscle_groups, media_webp, media_gif, modality, primary_muscle, secondary_muscles, equipment, movement_pattern, mobility_regions, classification_version, classification_status";

/** Catálogo inteiro (80 itens): uma leitura só, ordenada por grupo e posição. Exercício sem mídia vem com URL vazia (placeholder na tela). */
export async function listExerciseLibrary(): Promise<ExerciseLibraryItem[]> {
  const { data, error } = await supabase
    .from("exercise_library")
    .select(EXERCISE_LIBRARY_COLUMNS)
    .order("group_order", { ascending: true })
    .order("sort_order", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as ExerciseLibraryRow[]).map(mapExerciseLibraryRow);
}

export function mapExerciseLibraryRow(r: ExerciseLibraryRow): ExerciseLibraryItem {
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  return {
    id: r.id,
    name: r.name,
    groupKey: r.group_key,
    groupLabel: r.group_label,
    groupOrder: r.group_order,
    sortOrder: r.sort_order,
    aliases: r.aliases ?? [],
    muscleGroups: r.muscle_groups ?? [],
    mediaUrl: exerciseMediaUrl(base, r.media_webp),
    gifUrl: exerciseMediaUrl(base, r.media_gif),
    modality: r.modality,
    primaryMuscle: r.primary_muscle,
    secondaryMuscles: r.secondary_muscles ?? [],
    equipment: r.equipment,
    movementPattern: r.movement_pattern,
    mobilityRegions: r.mobility_regions ?? [],
    version: r.classification_version,
    status: r.classification_status,
  };
}

export interface ClassificationInput {
  id: string;
  modality: Modality | null;
  primaryMuscle: MuscleKey | null;
  secondaryMuscles: MuscleKey[];
  equipment: Equipment | null;
  movementPattern: MovementPattern | null;
  mobilityRegions: MobilityRegion[];
}
export interface ClassificationResult { id: string; version: number; status: ClassificationStatus; changed: boolean }

/** Edita a classificação (RPC SECURITY DEFINER; o servidor decide quem pode). Só sobe a versão se algo mudou; execuções antigas não são tocadas. */
export async function updateExerciseClassification(i: ClassificationInput): Promise<ClassificationResult> {
  const { data, error } = await supabase.rpc("update_exercise_classification", {
    p_id: i.id, p_modality: i.modality, p_primary_muscle: i.primaryMuscle, p_secondary_muscles: i.secondaryMuscles,
    p_equipment: i.equipment, p_movement_pattern: i.movementPattern, p_mobility_regions: i.mobilityRegions,
  });
  if (error) throw error;
  return data as ClassificationResult;
}

/** Mensagem pt-BR para o `hint` da RPC. */
export function classificationErrorMessage(err: unknown): string {
  switch ((err as { hint?: string } | null)?.hint) {
    case "NOT_EDITOR": return "Só educador físico, fisioterapeuta ou o admin da clínica edita a classificação.";
    case "SECONDARY_INVALID": return "O músculo primário não pode ser também secundário (máximo de 5 secundários).";
    case "NOT_FOUND": return "Esse exercício não existe mais na biblioteca.";
    default: return "Não foi possível salvar a classificação. Tente de novo.";
  }
}
