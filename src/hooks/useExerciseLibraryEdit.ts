import { useDisciplinePermissions } from "@/hooks/useDisciplines";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useIsClinicAdmin } from "@/hooks/useIsClinicAdmin";

/**
 * Quem vê o botão "Editar classificação": a regra do treino (educador físico ou fisioterapeuta) somada ao admin da clínica.
 * É gating de tela; quem decide é o servidor (update_exercise_classification) e a Recepção/Financeiro/Estoque nunca passam.
 */
export function useCanEditExerciseLibrary(): boolean {
  const { data: professional } = useCurrentProfessional();
  const { perms } = useDisciplinePermissions();
  const { isClinicAdmin } = useIsClinicAdmin(professional?.clinicId ?? null);
  return perms.canEditWorkout || isClinicAdmin;
}
