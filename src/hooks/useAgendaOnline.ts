import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  addBlock, getAgendaAccess, getAgendaSettings, getAvailability, listAgendaPros, listAgendaRequests, listAgendaServices, refuseRequest, removeBlock, saveAgendaService, saveBands, scheduleRequest, setAgendaSettings,
} from "@/lib/api/agendaOnline";
import type { AgendaSettings } from "@/lib/domain/agendaOnline";

const k = {
  access: (c: string) => ["agendaOnline", c, "access"] as const,
  settings: (c: string) => ["agendaOnline", c, "settings"] as const,
  services: (c: string) => ["agendaOnline", c, "services"] as const,
  pros: (c: string) => ["agendaOnline", c, "pros"] as const,
  avail: (p: string) => ["agendaOnline", "availability", p] as const,
  requests: (c: string) => ["agendaOnline", c, "requests"] as const,
};
const on = (id: string | null) => ({ enabled: Boolean(id) });

export const useAgendaAccess = (clinicId: string | null) => useQuery({ queryKey: k.access(clinicId ?? "none"), queryFn: () => getAgendaAccess(clinicId as string), staleTime: 60_000, ...on(clinicId) });
export const useAgendaSettings = (clinicId: string | null) => useQuery({ queryKey: k.settings(clinicId ?? "none"), queryFn: () => getAgendaSettings(clinicId as string), ...on(clinicId) });
export const useAgendaServices = (clinicId: string | null) => useQuery({ queryKey: k.services(clinicId ?? "none"), queryFn: () => listAgendaServices(clinicId as string), ...on(clinicId) });
export const useAgendaPros = (clinicId: string | null) => useQuery({ queryKey: k.pros(clinicId ?? "none"), queryFn: () => listAgendaPros(clinicId as string), ...on(clinicId) });
export const useAvailability = (professionalId: string | null) => useQuery({ queryKey: k.avail(professionalId ?? "none"), queryFn: () => getAvailability(professionalId as string), ...on(professionalId) });
export const useAgendaRequests = (clinicId: string | null, status: string | null = "aberto") =>
  useQuery({ queryKey: [...k.requests(clinicId ?? "none"), status], queryFn: () => listAgendaRequests(clinicId as string, status), refetchInterval: 60_000, ...on(clinicId) });

export function useAgendaMutations(clinicId: string, professionalId: string | null) {
  const qc = useQueryClient();
  const inv = (key: readonly unknown[]) => () => qc.invalidateQueries({ queryKey: key });
  return {
    saveSettings: useMutation({ mutationFn: (s: AgendaSettings) => setAgendaSettings(clinicId, s), onSuccess: inv(k.settings(clinicId)) }),
    saveService: useMutation({ mutationFn: saveAgendaService, onSuccess: inv(k.services(clinicId)) }),
    saveBands: useMutation({ mutationFn: (v: Parameters<typeof saveBands>) => saveBands(...v), onSuccess: inv(k.avail(professionalId ?? "none")) }),
    addBlock: useMutation({ mutationFn: addBlock, onSuccess: inv(k.avail(professionalId ?? "none")) }),
    removeBlock: useMutation({ mutationFn: removeBlock, onSuccess: inv(k.avail(professionalId ?? "none")) }),
    schedule: useMutation({ mutationFn: scheduleRequest, onSuccess: () => { qc.invalidateQueries({ queryKey: k.requests(clinicId) }); qc.invalidateQueries({ queryKey: ["appointments"] }); } }),
    refuse: useMutation({ mutationFn: (v: { id: string; reason: string }) => refuseRequest(v.id, v.reason), onSuccess: inv(k.requests(clinicId)) }),
  };
}
