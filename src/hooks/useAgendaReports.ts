import { useQuery } from "@tanstack/react-query";

import { getAgendaReport } from "@/lib/api/agendaReports";
import { rangeError, type ReportFilters } from "@/lib/domain/agendaReports";

export const useAgendaReport = (clinicId: string | null | undefined, f: ReportFilters) =>
  useQuery({
    queryKey: ["agendaReports", clinicId ?? "none", f.from, f.to, f.unitId, f.professionalId],
    queryFn: () => getAgendaReport(clinicId as string, f),
    enabled: Boolean(clinicId) && rangeError(f.from, f.to) === null,
    staleTime: 30_000,
  });
