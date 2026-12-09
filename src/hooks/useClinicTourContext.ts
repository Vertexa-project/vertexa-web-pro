import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useFinContext } from "@/hooks/useFin";
import { useIsClinicAdmin } from "@/hooks/useIsClinicAdmin";
import type { ClinicTourContext } from "@/components/onboarding/clinicTourSteps";
import { hasClinicalAccess } from "@/lib/domain/vertexaAi";
import { gestaoTabs } from "@/lib/domain/gestaoNav";

/**
 * Perfil de quem está logado, na mesma regra do menu (useVisibleMainNav): quais áreas aparecem para ele.
 * `ready` só fica true quando as respostas chegaram, para o tour não abrir com passos faltando.
 */
export function useClinicTourContext(): { ready: boolean; context: ClinicTourContext } {
  const { data: professional, isLoading: professionalLoading } = useCurrentProfessional();
  const { isClinicAdmin, isLoading: adminLoading } = useIsClinicAdmin(professional?.clinicId ?? null);
  const { access, isLoading: finLoading } = useFinContext();
  return {
    ready: !professionalLoading && !adminLoading && !finLoading,
    context: {
      hasClinical: hasClinicalAccess(isClinicAdmin || access.isAdmin, access.roles.map((r) => r.role)),
      gestaoLabels: gestaoTabs(isClinicAdmin, access).map((t) => t.label),
    },
  };
}
