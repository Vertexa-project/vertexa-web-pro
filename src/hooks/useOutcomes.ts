import { useQuery } from "@tanstack/react-query";

import { getPendingOutcomes } from "@/lib/api/outcomes";

export const useOutcomes = (clinicId: string | null) =>
  useQuery({ queryKey: ["outcomes", clinicId ?? "none"], queryFn: () => getPendingOutcomes(clinicId as string), enabled: Boolean(clinicId), retry: false, staleTime: 0 });
