import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  dispatchEmail, fetchCommSettings, fetchCommTimeline, fetchEmailMode, fetchPatientContact, saveCommSettings, sendCommunication, setPatientAcceptsEmail,
  type SaveCommSettingsInput, type SendCommInput,
} from "@/lib/api/communications";
import { qk } from "@/lib/queryKeys";

export const useCommSettings = (clinicId: string | null | undefined) =>
  useQuery({ queryKey: qk.commSettings(clinicId ?? "none"), queryFn: () => fetchCommSettings(clinicId as string), enabled: Boolean(clinicId), staleTime: 60_000 });

export const useEmailMode = (clinicId: string | null | undefined) =>
  useQuery({ queryKey: qk.commEmailMode(clinicId ?? "none"), queryFn: () => fetchEmailMode(clinicId as string), enabled: Boolean(clinicId), staleTime: 60_000 });

export const usePatientContact = (patientId: string | null | undefined, enabled = true) =>
  useQuery({ queryKey: qk.patientContact(patientId ?? "none"), queryFn: () => fetchPatientContact(patientId as string), enabled: Boolean(patientId) && enabled });

export const useCommTimeline = (patientId: string) =>
  useQuery({ queryKey: qk.patientComms(patientId), queryFn: () => fetchCommTimeline(patientId), enabled: Boolean(patientId) });

export function useSaveCommSettings(clinicId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: Omit<SaveCommSettingsInput, "clinicId">) => saveCommSettings({ ...i, clinicId: clinicId as string }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.commSettings(clinicId ?? "none") });
      qc.invalidateQueries({ queryKey: qk.commEmailMode(clinicId ?? "none") });
    },
  });
}

export function useSendCommunication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: SendCommInput) => sendCommunication(i),
    onSuccess: (_r, i) => { qc.invalidateQueries({ queryKey: qk.patientComms(i.patientId) }); },
  });
}

export function useResendEmail(patientId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (logId: string) => dispatchEmail(logId), onSuccess: () => { qc.invalidateQueries({ queryKey: qk.patientComms(patientId) }); } });
}

export function useSetAcceptsEmail(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: boolean) => setPatientAcceptsEmail(patientId, v),
    onSuccess: () => { qc.invalidateQueries({ queryKey: qk.patientContact(patientId) }); },
  });
}
