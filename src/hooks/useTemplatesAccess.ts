import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useFinContext } from "@/hooks/useFin";
import { useIsClinicAdmin } from "@/hooks/useIsClinicAdmin";

export interface TemplatesAccess {
  isLoading: boolean;
  /** Pode abrir "Modelos de prontuário" (equipe clínica, Gestor e admin; nunca Recepção, Financeiro ou Estoque). */
  canOpen: boolean;
  /** Cria e edita modelos da clínica (admin e Gestor: é configuração, não dado de paciente). */
  canInstitutional: boolean;
  /** Cria o próprio modelo (profissional clínico). */
  canPersonal: boolean;
}

/** Só decide o que MOSTRAR; quem decide de verdade é o banco (RPCs clinical_template_*). Fail-closed enquanto carrega. */
export function useTemplatesAccess(): TemplatesAccess {
  const { data: professional, isLoading: profLoading } = useCurrentProfessional();
  const { isClinicAdmin, isLoading: adminLoading } = useIsClinicAdmin(professional?.clinicId ?? null);
  const { access, isLoading: finLoading } = useFinContext();
  const roles = access.roles.map((r) => r.role);
  const desk = roles.some((r) => r === "recepcao" || r === "financeiro" || r === "estoquista");
  const gestor = roles.includes("gestor");
  const canInstitutional = isClinicAdmin || gestor;
  const canPersonal = Boolean(professional) && (isClinicAdmin || (!desk && !gestor));
  const canOpen = (isClinicAdmin || !desk) && (canInstitutional || Boolean(professional));
  return { isLoading: profLoading || adminLoading || finLoading, canOpen, canInstitutional, canPersonal };
}
