import { getWeekPoints } from "@/lib/api/weekPoints";

/** Mesma chave no card, no recado e na leitura adiantada da ficha. */
export const weekPointsQuery = (patientId: string) => ({ queryKey: ["weekPoints", patientId] as const, queryFn: () => getWeekPoints(patientId), retry: false as const });
