import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  completePatientReminder,
} from "@/lib/api/patientReminders";
import {
  completeSecretaryTask, createExamOrder, createSecretaryTask, deleteExamOrder, fetchSecretaryQueue, findPatientCandidates, listPatientExamOrders,
  markReturnDone, setExamItemStatus, type CreateTaskInput,
} from "@/lib/api/secretary";
import type { ExamItemStatus } from "@/lib/domain/secretary";
import { setCareMilestoneStatus } from "@/lib/api/careSchedule";
import { qk } from "@/lib/queryKeys";

export const useSecretaryQueue = (clinicId: string | null | undefined) =>
  useQuery({
    queryKey: qk.secretaryQueue(clinicId ?? "none"),
    queryFn: () => fetchSecretaryQueue(clinicId as string),
    enabled: Boolean(clinicId),
    staleTime: 30_000,
  });

/** Qualquer mudança nas filas refaz a fila do Hoje, os lembretes da ficha e os pedidos de exame. */
function useRefreshAll() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: qk.secretaryAll });
    qc.invalidateQueries({ queryKey: qk.clinicReminders });
    qc.invalidateQueries({ queryKey: ["patient"] });
  };
}

export function useCreateTask() {
  const done = useRefreshAll();
  return useMutation({ mutationFn: (i: CreateTaskInput) => createSecretaryTask(i), onSuccess: done });
}
export function useCompleteTask() {
  const done = useRefreshAll();
  return useMutation({ mutationFn: (v: { id: string; done: boolean }) => completeSecretaryTask(v.id, v.done), onSuccess: done });
}
export function useMarkReturnDone() {
  const done = useRefreshAll();
  return useMutation({ mutationFn: (patientId: string) => markReturnDone(patientId), onSuccess: done });
}
export function useCompleteExamReminder() {
  const done = useRefreshAll();
  return useMutation({ mutationFn: (reminderId: string) => completePatientReminder(reminderId, true), onSuccess: done });
}
/** Marcar feito um marco do cronograma direto do Hoje (a ficha do paciente também refaz). */
export function useCompleteCareMilestone() {
  const done = useRefreshAll();
  return useMutation({ mutationFn: (id: string) => setCareMilestoneStatus(id, "done"), onSuccess: done });
}
export function useSetExamItem() {
  const done = useRefreshAll();
  return useMutation({ mutationFn: (v: { itemId: string; status: ExamItemStatus }) => setExamItemStatus(v.itemId, v.status), onSuccess: done });
}
export function useCreateExamOrder() {
  const done = useRefreshAll();
  return useMutation({ mutationFn: (v: { patientId: string; title: string; dueOn: string | null; items: string[] }) => createExamOrder(v.patientId, v.title, v.dueOn, v.items), onSuccess: done });
}
export function useDeleteExamOrder() {
  const done = useRefreshAll();
  return useMutation({ mutationFn: (id: string) => deleteExamOrder(id), onSuccess: done });
}

export const usePatientExamOrders = (patientId: string) =>
  useQuery({ queryKey: qk.patientExamOrders(patientId), queryFn: () => listPatientExamOrders(patientId), enabled: Boolean(patientId) });

export { findPatientCandidates };
