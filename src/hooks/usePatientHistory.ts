import { useQuery } from "@tanstack/react-query";

import { getPatientHistory } from "@/lib/api/patientHistory";
import { qk } from "@/lib/queryKeys";

export const usePatientHistory = (patientId: string, clinicId: string | null) =>
  useQuery({
    queryKey: qk.patientHistory(patientId, clinicId),
    queryFn: () => getPatientHistory(patientId, clinicId),
    enabled: Boolean(patientId),
  });
