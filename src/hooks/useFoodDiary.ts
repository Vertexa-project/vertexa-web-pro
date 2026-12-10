import { useQuery } from "@tanstack/react-query";

import { getPatientFoodDiary } from "@/lib/api/foodDiary";

export const foodDiaryKey = (patientId: string, from: string, to: string) => ["patient", patientId, "foodDiary", from, to] as const;

export function useFoodDiary(patientId: string, from: string, to: string) {
  return useQuery({ queryKey: foodDiaryKey(patientId, from, to), queryFn: () => getPatientFoodDiary(patientId, from, to), enabled: Boolean(patientId), staleTime: 30_000, retry: false });
}
