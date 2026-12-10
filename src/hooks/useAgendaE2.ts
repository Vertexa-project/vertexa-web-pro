import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  appointmentHistory, deleteWaitlist, listLocations, listWaitlist, saveLocation, saveWaitlist, scheduleFromWaitlist, searchWaitlistPatients, setClinicNotice, setSituation,
} from "@/lib/api/agendaE2";
import { getAgendaSettings } from "@/lib/api/agendaOnline";
import type { AppointmentSituation } from "@/types/db";

const k = {
  locations: (c: string) => ["agendaE2", c, "locations"] as const,
  waitlist: (c: string) => ["agendaE2", c, "waitlist"] as const,
  history: (a: string) => ["agendaE2", "history", a] as const,
};
const on = (id: string | null | undefined) => ({ enabled: Boolean(id) });

export const useLocations = (clinicId: string | null | undefined) =>
  useQuery({ queryKey: k.locations(clinicId ?? "none"), queryFn: () => listLocations(clinicId as string), staleTime: 60_000, ...on(clinicId) });

export const useWaitlist = (clinicId: string | null | undefined, status: "aguardando" | "marcado" | "todos" = "aguardando") =>
  useQuery({ queryKey: [...k.waitlist(clinicId ?? "none"), status], queryFn: () => listWaitlist(clinicId as string, status), ...on(clinicId) });

export const usePatientSearch = (clinicId: string | null | undefined, q: string, enabled: boolean) =>
  useQuery({ queryKey: ["agendaE2", clinicId ?? "none", "patients", q], queryFn: () => searchWaitlistPatients(clinicId as string, q), enabled: Boolean(clinicId) && enabled, staleTime: 30_000 });

export const useSituationHistory = (appointmentId: string | null | undefined) =>
  useQuery({ queryKey: k.history(appointmentId ?? "none"), queryFn: () => appointmentHistory(appointmentId as string), ...on(appointmentId) });

/** Texto das orientações ao paciente da clínica (vem junto das regras da autoagenda). */
export const useClinicNotice = (clinicId: string | null | undefined) =>
  useQuery({ queryKey: ["agendaE2", clinicId ?? "none", "notice"], queryFn: () => getAgendaSettings(clinicId as string).then((s) => (s as unknown as { patient_notice?: string | null }).patient_notice ?? ""), ...on(clinicId) });

export function useLocationMutations(clinicId: string) {
  const qc = useQueryClient();
  return {
    save: useMutation({ mutationFn: (i: Parameters<typeof saveLocation>[1]) => saveLocation(clinicId, i), onSuccess: () => { void qc.invalidateQueries({ queryKey: ["agendaE2", clinicId, "locations"] }); void qc.invalidateQueries({ queryKey: ["agendaOnline"] }); } }),
    saveNotice: useMutation({ mutationFn: (text: string) => setClinicNotice(clinicId, text), onSuccess: () => { void qc.invalidateQueries({ queryKey: ["agendaE2", clinicId, "notice"] }); void qc.invalidateQueries({ queryKey: ["agendaOnline", clinicId, "settings"] }); } }),
  };
}

export function useWaitlistMutations(clinicId: string) {
  const qc = useQueryClient();
  const done = () => { void qc.invalidateQueries({ queryKey: k.waitlist(clinicId) }); };
  return {
    save: useMutation({ mutationFn: (i: Parameters<typeof saveWaitlist>[1]) => saveWaitlist(clinicId, i), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => deleteWaitlist(id), onSuccess: done }),
    schedule: useMutation({ mutationFn: (i: Parameters<typeof scheduleFromWaitlist>[0]) => scheduleFromWaitlist(i), onSuccess: () => { done(); void qc.invalidateQueries({ queryKey: ["appointments", clinicId] }); } }),
  };
}

export function useSituationMutation(clinicId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; situation: AppointmentSituation; note?: string }) => setSituation(v.id, v.situation, v.note),
    onSuccess: (_r, v) => { void qc.invalidateQueries({ queryKey: ["appointments", clinicId] }); void qc.invalidateQueries({ queryKey: k.history(v.id) }); },
  });
}
