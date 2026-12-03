import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useFinContext } from "@/hooks/useFin";
import { useIsClinicAdmin } from "@/hooks/useIsClinicAdmin";
import { canSeeExpedicoes } from "@/lib/domain/expedicoes";

/** Quem vê o painel de Expedições (admin, clínico ou gestor; a barreira real é o servidor) e se é ADMIN (só ele liga e desliga). */
export function useExpedicoesAccess() {
  const { data: professional, isLoading: proLoading } = useCurrentProfessional();
  const clinicId = professional?.clinicId ?? null;
  const { isClinicAdmin, isLoading: adminLoading } = useIsClinicAdmin(clinicId);
  const { access, isLoading: finLoading } = useFinContext();
  const isAdmin = isClinicAdmin || access.isAdmin;
  return { clinicId, isAdmin, loading: proLoading || adminLoading || finLoading, allowed: canSeeExpedicoes(isAdmin, access.roles.map((r) => r.role)) };
}
