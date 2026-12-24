import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getMessageConfig, getMessageHistory, listQuickMessages, saveMessageConfig, saveMessageSettings, saveQuickMessage, sendQuickMessage } from "@/lib/api/agendaMessages";
import type { MsgItemInput, MsgSettings } from "@/lib/domain/agendaMessages";

const on = (id: string | null | undefined) => ({ enabled: Boolean(id) });

export const useMessageConfig = (clinicId: string | null | undefined) =>
  useQuery({ queryKey: ["agendaMessages", clinicId ?? "none", "config"], queryFn: () => getMessageConfig(clinicId as string), ...on(clinicId) });

export function useSaveMessageConfig(clinicId: string) {
  const qc = useQueryClient();
  return useMutation({
    // os dados da clínica vão antes: o servidor só liga a cobrança e a avaliação com eles gravados
    mutationFn: async (v: { items: MsgItemInput[]; settings: MsgSettings }) => { await saveMessageSettings(clinicId, v.settings); await saveMessageConfig(clinicId, v.items); },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["agendaMessages", clinicId] }); void qc.invalidateQueries({ queryKey: ["agendaOnline", clinicId, "settings"] }); },
  });
}

/** Histórico das mensagens da consulta (tipo, canal, quando, simulado/enviado). */
export const useMessageHistory = (appointmentId: string | null | undefined) =>
  useQuery({ queryKey: ["agendaMessages", "history", appointmentId ?? "none"], queryFn: () => getMessageHistory(appointmentId as string), ...on(appointmentId) });

export const useQuickMessages = (clinicId: string | null | undefined, enabled = true) =>
  useQuery({ queryKey: ["agendaMessages", clinicId ?? "none", "quick"], queryFn: () => listQuickMessages(clinicId as string), enabled: Boolean(clinicId) && enabled });

export function useQuickMutations(clinicId: string) {
  const qc = useQueryClient();
  return {
    save: useMutation({ mutationFn: (i: Parameters<typeof saveQuickMessage>[1]) => saveQuickMessage(clinicId, i), onSuccess: () => { void qc.invalidateQueries({ queryKey: ["agendaMessages", clinicId, "quick"] }); } }),
    send: useMutation({
      mutationFn: (i: { appointmentId: string; templateId: string; channels: Array<"app" | "email"> }) => sendQuickMessage(i.appointmentId, i.templateId, i.channels),
      onSuccess: (_r, v) => { void qc.invalidateQueries({ queryKey: ["agendaMessages", "history", v.appointmentId] }); },
    }),
  };
}
