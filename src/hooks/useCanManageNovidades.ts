import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useFinContext } from "@/hooks/useFin";
import { useIsClinicAdmin } from "@/hooks/useIsClinicAdmin";
import { canManageNovidades } from "@/lib/domain/novidades";

/** Quem pode publicar avisos (mesma regra do servidor). `clinicId` da clínica do logado. */
export function useCanManageNovidades() {
  const { data: professional, isLoading: proLoading } = useCurrentProfessional();
  const clinicId = professional?.clinicId ?? null;
  const { isClinicAdmin, isLoading: adminLoading } = useIsClinicAdmin(clinicId);
  const { access, isLoading: finLoading } = useFinContext();
  const isLoading = proLoading || adminLoading || finLoading;
  return { clinicId, isLoading, allowed: !isLoading && canManageNovidades(isClinicAdmin || access.isAdmin, access.roles.map((r) => r.role)) };
}
