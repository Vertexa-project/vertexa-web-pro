// Hooks do WhatsApp (Quadro #2577). A caixa atualiza sozinha (a cada poucos segundos) enquanto a aba está aberta.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useFinContext } from "@/hooks/useFin";
import { useIsClinicAdmin } from "@/hooks/useIsClinicAdmin";
import * as api from "@/lib/api/whatsapp";
import { canAttendWhatsapp, type WaStage } from "@/lib/domain/whatsapp";

const K = ["whatsapp"] as const;
const POLL_LIST = 8_000;
const POLL_THREAD = 5_000;

/** Mostra a aba/menu do WhatsApp? Só decide o que MOSTRAR (o banco recusa o resto). */
export function useCanSeeWhatsapp(): { allowed: boolean; loading: boolean; clinicId: string | null } {
  const { data: professional, isLoading: pl } = useCurrentProfessional();
  const clinicId = professional?.clinicId ?? null;
  const { isClinicAdmin, isLoading: al } = useIsClinicAdmin(clinicId);
  const { access, isLoading: fl } = useFinContext();
  return { allowed: canAttendWhatsapp(isClinicAdmin || access.isAdmin, access.roles.map((r) => r.role)), loading: pl || al || fl, clinicId };
}

export const useWaAccess = (clinicId: string | null) =>
  useQuery({ queryKey: [...K, "access", clinicId], queryFn: () => api.getWaAccess(clinicId as string), enabled: Boolean(clinicId), staleTime: 30_000 });

export const useWaSetup = (clinicId: string | null, on: boolean) =>
  useQuery({ queryKey: [...K, "setup", clinicId], queryFn: () => api.getWaSetup(clinicId as string), enabled: Boolean(clinicId) && on, retry: false });

export const useWaEsConfig = (clinicId: string | null) =>
  useQuery({ queryKey: [...K, "es-config", clinicId], queryFn: () => api.getWaEsConfig(clinicId as string), enabled: Boolean(clinicId), staleTime: 5 * 60_000, retry: false });

export const useWaLeads = (clinicId: string | null, filters: api.WaLeadFilters, on = true) =>
  useQuery({ queryKey: [...K, "leads", clinicId, filters], queryFn: () => api.listWaLeads(clinicId as string, filters), enabled: Boolean(clinicId) && on, refetchInterval: POLL_LIST, retry: false });

export const useWaStageCounts = (clinicId: string | null, on = true) =>
  useQuery({ queryKey: [...K, "counts", clinicId], queryFn: () => api.getWaStageCounts(clinicId as string), enabled: Boolean(clinicId) && on, refetchInterval: POLL_LIST });

export const useWaMessages = (leadId: string | null) =>
  useQuery({ queryKey: [...K, "messages", leadId], queryFn: () => api.listWaMessages(leadId as string), enabled: Boolean(leadId), refetchInterval: POLL_THREAD });

export const useWaNotes = (leadId: string | null) => useQuery({ queryKey: [...K, "notes", leadId], queryFn: () => api.listWaNotes(leadId as string), enabled: Boolean(leadId) });
export const useWaAttendants = (clinicId: string | null, on = true) =>
  useQuery({ queryKey: [...K, "attendants", clinicId], queryFn: () => api.listWaAttendants(clinicId as string), enabled: Boolean(clinicId) && on, staleTime: 5 * 60_000 });
export const useWaPatientSuggestions = (leadId: string | null, on: boolean) =>
  useQuery({ queryKey: [...K, "suggest", leadId], queryFn: () => api.suggestWaPatients(leadId as string), enabled: Boolean(leadId) && on });
export const useWaTemplates = (clinicId: string | null, on: boolean) =>
  useQuery({ queryKey: [...K, "templates", clinicId], queryFn: () => api.listWaTemplates(clinicId as string), enabled: Boolean(clinicId) && on, staleTime: 60_000, retry: false });

function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: K });
}

export function useSaveWaConnection(clinicId: string) {
  const inv = useInvalidate();
  return useMutation({ mutationFn: (i: { phoneNumberId: string; wabaId: string; appSecret: string; accessToken: string }) => api.saveWaConnection({ clinicId, ...i }), onSuccess: inv });
}
export function useCompleteWaEs(clinicId: string) {
  const inv = useInvalidate();
  return useMutation({ mutationFn: (i: { code: string; wabaId: string; phoneNumberId: string | null }) => api.completeWaEs({ clinicId, ...i }), onSettled: inv });
}
export function useDisconnectWa(clinicId: string) {
  const inv = useInvalidate();
  return useMutation({ mutationFn: () => api.disconnectWa(clinicId), onSuccess: inv });
}
export function useCheckWa(clinicId: string) {
  const inv = useInvalidate();
  return useMutation({ mutationFn: () => api.checkWaOnMeta(clinicId), onSettled: inv });
}
export function useSendWaText(clinicId: string, leadId: string) {
  const inv = useInvalidate();
  return useMutation({ mutationFn: (i: { requestId: string; text: string }) => api.sendWaText({ clinicId, leadId, ...i }), onSettled: inv });
}
export function useSendWaTemplate(clinicId: string, leadId: string) {
  const inv = useInvalidate();
  return useMutation({ mutationFn: (i: { requestId: string; name: string; language: string; values: Record<string, string> }) => api.sendWaTemplate({ clinicId, leadId, ...i }), onSettled: inv });
}
export function useRetryWaMessage(clinicId: string) {
  const inv = useInvalidate();
  return useMutation({ mutationFn: (messageId: string) => api.retryWaMessage(clinicId, messageId), onSettled: inv });
}
export function useWaLeadActions(leadId: string) {
  const inv = useInvalidate();
  return {
    assign: useMutation({ mutationFn: (professionalId: string | null) => api.assignWaLead(leadId, professionalId), onSuccess: inv }),
    stage: useMutation({ mutationFn: (i: { stage: WaStage; reason?: string }) => api.setWaStage(leadId, i.stage, i.reason), onSuccess: inv }),
    note: useMutation({ mutationFn: (body: string) => api.addWaNote(leadId, body), onSuccess: inv }),
    link: useMutation({ mutationFn: (patientId: string | null) => api.linkWaPatient(leadId, patientId), onSuccess: inv }),
    read: useMutation({ mutationFn: () => api.markWaRead(leadId), onSuccess: inv }),
  };
}
