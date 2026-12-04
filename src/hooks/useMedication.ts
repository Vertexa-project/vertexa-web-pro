import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  addStatement, cancelApp, changeSchedule, completeReview, confirmApp, deleteDelivery, dismissReport, dispatchReminders, getMedOverview, getMedSettings, linkExam, listPendingExams, listStockLots, listStockOptions,
  previewScheduleChange, reconcile, registerDelivery, rescheduleApp, saveSchedule, setMedSettings, suspendItem, unlinkExam,
} from "@/lib/api/medication";

const key = (patientId: string) => ["patient", patientId, "medication"] as const;

export const useMedOverview = (patientId: string) => useQuery({ queryKey: key(patientId), queryFn: () => getMedOverview(patientId), enabled: Boolean(patientId) });
export const useMedStockOptions = (patientId: string, enabled: boolean) =>
  useQuery({ queryKey: [...key(patientId), "stock"], queryFn: () => listStockOptions(patientId), enabled, staleTime: 15_000 });
export const useMedStockLots = (patientId: string, itemId: string | null, unitId: string | null) =>
  useQuery({ queryKey: [...key(patientId), "lots", itemId, unitId], queryFn: () => listStockLots({ patientId, itemId: itemId as string, unitId: unitId as string }), enabled: Boolean(itemId && unitId) });
export const usePendingExams = (patientId: string, enabled: boolean) =>
  useQuery({ queryKey: [...key(patientId), "exams"], queryFn: () => listPendingExams(patientId), enabled });
export const useSchedulePreview = (input: { itemId: string; kind: Parameters<typeof previewScheduleChange>[0]["kind"]; n: number; nextOn: string } | null, patientId: string) =>
  useQuery({ queryKey: [...key(patientId), "preview", input], queryFn: () => previewScheduleChange(input as NonNullable<typeof input>), enabled: input !== null, staleTime: 0, gcTime: 0 });

/** Qualquer escrita refaz a ficha (e o estoque, quando houve baixa). */
export function useMedMutations(patientId: string) {
  const qc = useQueryClient();
  const o = { onSuccess: () => qc.invalidateQueries({ queryKey: key(patientId) }) };
  return {
    addStatement: useMutation({ mutationFn: addStatement, ...o }),
    reconcile: useMutation({ mutationFn: reconcile, ...o }),
    suspend: useMutation({ mutationFn: suspendItem, ...o }),
    saveSchedule: useMutation({ mutationFn: saveSchedule, ...o }),
    changeSchedule: useMutation({ mutationFn: changeSchedule, ...o }),
    reschedule: useMutation({ mutationFn: rescheduleApp, ...o }),
    cancel: useMutation({ mutationFn: cancelApp, ...o }),
    confirm: useMutation({ mutationFn: confirmApp, onSuccess: () => { qc.invalidateQueries({ queryKey: key(patientId) }); qc.invalidateQueries({ queryKey: ["stock"] }); } }),
    deliver: useMutation({ mutationFn: registerDelivery, onSuccess: () => { qc.invalidateQueries({ queryKey: key(patientId) }); qc.invalidateQueries({ queryKey: ["stock"] }); } }),
    removeDelivery: useMutation({ mutationFn: deleteDelivery, onSuccess: () => { qc.invalidateQueries({ queryKey: key(patientId) }); qc.invalidateQueries({ queryKey: ["stock"] }); } }),
    dismiss: useMutation({ mutationFn: dismissReport, ...o }),
    linkExam: useMutation({ mutationFn: linkExam, ...o }),
    unlinkExam: useMutation({ mutationFn: unlinkExam, ...o }),
    completeReview: useMutation({ mutationFn: completeReview, ...o }),
    dispatch: useMutation({ mutationFn: dispatchReminders, ...o }),
  };
}

export const useMedSettings = (clinicId: string | null) =>
  useQuery({ queryKey: ["clinic", clinicId, "medSettings"], queryFn: () => getMedSettings(clinicId as string), enabled: Boolean(clinicId) });
export function useSetMedSettings(clinicId: string | null) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (enabled: boolean) => setMedSettings(clinicId as string, enabled), onSuccess: () => qc.invalidateQueries({ queryKey: ["clinic", clinicId, "medSettings"] }) });
}
