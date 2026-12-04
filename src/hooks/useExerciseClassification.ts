import { useMutation, useQueryClient } from "@tanstack/react-query";

import { updateExerciseClassification } from "@/lib/api/exerciseLibrary";
import { qk } from "@/lib/queryKeys";

export function useUpdateExerciseClassification() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: updateExerciseClassification,
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.exerciseLibrary }),
  });
}
