import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  careMilestoneExamOrder, createCareSchedule, dischargeCareSchedule, fetchCareSchedule, fetchCareTemplate, pauseCareSchedule,
  rescheduleCareMilestone, resumeCareSchedule, saveCareTemplate, setCareMilestoneStatus,
} from "@/lib/api/careSchedule";
import type { TemplateStep } from "@/lib/domain/careSchedule";
import { qk } from "@/lib/queryKeys";

export const useCareSchedule = (patientId: string) =>
  useQuery({ queryKey: qk.patientCare(patientId), queryFn: () => fetchCareSchedule(patientId), enabled: Boolean(patientId) });

export const useCareTemplate = (clinicId: string | null | undefined, enabled = true) =>
  useQuery({ queryKey: qk.careTemplate(clinicId ?? "none"), queryFn: () => fetchCareTemplate(clinicId as string), enabled: Boolean(clinicId) && enabled });

/** Qualquer mudança no cronograma refaz a ficha, a fila Cronograma do Hoje (secretary_queue) e os pedidos de exame. */
function useRefresh(patientId: string) {
  const qc = useQueryClient();
  return () => {
    // a ação só termina com o cronograma relido: a tela já mostra a data nova quando a janela fecha
    const fresh = qc.invalidateQueries({ queryKey: qk.patientCare(patientId) });
    qc.invalidateQueries({ queryKey: qk.secretaryAll });
    qc.invalidateQueries({ queryKey: qk.patientExamOrders(patientId) });
    qc.invalidateQueries({ queryKey: qk.clinicReminders });
    return fresh;
  };
}

export function useCareActions(patientId: string) {
  const done = useRefresh(patientId);
  const opts = { onSuccess: done };
  return {
    create: useMutation({ mutationFn: (start: string | null) => createCareSchedule(patientId, start), ...opts }),
    pause: useMutation({ mutationFn: () => pauseCareSchedule(patientId), ...opts }),
    resume: useMutation({ mutationFn: () => resumeCareSchedule(patientId), ...opts }),
    discharge: useMutation({ mutationFn: () => dischargeCareSchedule(patientId), ...opts }),
    setStatus: useMutation({ mutationFn: (v: { id: string; status: "done" | "skipped" | "planned" }) => setCareMilestoneStatus(v.id, v.status), ...opts }),
    reschedule: useMutation({ mutationFn: (v: { id: string; dueOn: string }) => rescheduleCareMilestone(v.id, v.dueOn), ...opts }),
    examOrder: useMutation({ mutationFn: (v: { id: string; items: string[] | null }) => careMilestoneExamOrder(v.id, v.items), ...opts }),
  };
}

export function useSaveCareTemplate(clinicId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (steps: TemplateStep[]) => saveCareTemplate(clinicId, steps),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.careTemplate(clinicId) }),
  });
}
