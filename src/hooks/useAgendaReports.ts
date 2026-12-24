import { useQuery } from "@tanstack/react-query";

import { getAgendaReport, getReportProfessionals } from "@/lib/api/agendaReports";
import { rangeError, type ReportFilters } from "@/lib/domain/agendaReports";

export const useReportProfessionals = (clinicId: string | null | undefined) =>
  useQuery({ queryKey: ["agendaReports", "professionals", clinicId ?? "none"], queryFn: () => getReportProfessionals(clinicId as string), enabled: Boolean(clinicId), staleTime: 60_000 });

export const useAgendaReport = (clinicId: string | null | undefined, f: ReportFilters) =>
  useQuery({
    queryKey: ["agendaReports", clinicId ?? "none", f.from, f.to, f.unitId, f.professionalId],
    queryFn: () => getAgendaReport(clinicId as string, f),
    enabled: Boolean(clinicId) && rangeError(f.from, f.to) === null,
    staleTime: 30_000,
  });
