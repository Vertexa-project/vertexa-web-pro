import { ClipboardList } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { useFinAccess } from "@/hooks/useFin";
import { useIsClinicAdmin } from "@/hooks/useIsClinicAdmin";
import { hasClinicalAccess } from "@/lib/domain/vertexaAi";

/** Atalho do preparo: só aparece a quem tem acesso clínico (a tela e o banco conferem de novo). */
export function PrepButton({ patientId, clinicId }: { patientId: string; clinicId: string | null }) {
  const { access } = useFinAccess(clinicId);
  const { isClinicAdmin } = useIsClinicAdmin(clinicId);
  if (!hasClinicalAccess(access.isAdmin || isClinicAdmin, access.roles.map((r) => r.role))) return null;
  return (
    <Button variant="outline" size="sm" asChild>
      <Link to={`/pacientes/${patientId}/preparo`}>
        <ClipboardList className="h-4 w-4" aria-hidden /> Preparo da consulta
      </Link>
    </Button>
  );
}
