import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { addBlockSeries, completeReminder, deleteReminder, getCalendarExtras, quickPatient, removeBlockSeries, saveReminder, searchAgendaPatients } from "@/lib/api/agendaQuick";
import { removeBlock } from "@/lib/api/agendaOnline";
import { useListPatients } from "@/hooks/usePatients";
import { qk } from "@/lib/queryKeys";
import type { PickerPatient } from "@/components/agenda/PatientPicker";

export function useCalendarExtras(clinicId: string | null, fromISO: string | null, toISO: string | null) {
  return useQuery({
    queryKey: ["agendaExtras", clinicId ?? "none", fromISO, toISO],
    queryFn: () => getCalendarExtras(clinicId as string, fromISO as string, toISO as string),
    enabled: Boolean(clinicId && fromISO && toISO),
    placeholderData: keepPreviousData,
  });
}

/**
 * Pacientes do campo de busca: a lista que a pessoa já tem, mais o que o banco acha por nome ou telefone
 * (a Recepção não recebe a lista completa). `extra` = quem acabou de ser cadastrado; `chosenId` = já escolhido ao abrir.
 */
export function useAgendaPatients(clinicId: string, extra: PickerPatient | null = null, chosenId: string | null = null) {
  const { data: list, isLoading: listLoading } = useListPatients();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);
  const found = useQuery({
    queryKey: ["agendaPatients", clinicId, query],
    queryFn: () => searchAgendaPatients(clinicId, query),
    enabled: query.length >= 2,
    placeholderData: keepPreviousData,
  }).data;
  // vindo do Acompanhamento ou do WhatsApp: quem não está na lista é buscado pelo código, para o nome aparecer no campo
  const missing = chosenId && !listLoading && !list?.some((p) => p.id === chosenId) ? chosenId : null;
  const chosen = useQuery({ queryKey: ["agendaPatients", clinicId, "id", missing], queryFn: () => searchAgendaPatients(clinicId, missing as string), enabled: Boolean(missing) }).data;
  const [seen, setSeen] = useState<Record<string, PickerPatient>>({});
  useEffect(() => {
    const all = [...(found ?? []), ...(chosen ?? [])];
    if (all.length) setSeen((s) => ({ ...s, ...Object.fromEntries(all.map((f) => [f.id, { id: f.id, phone: f.phone, profile: { full_name: f.name } }])) }));
  }, [found, chosen]);
  const patients = useMemo(() => {
    const byId = new Map<string, PickerPatient>((list ?? []).map((p) => [p.id, p]));
    for (const p of [...Object.values(seen), ...(extra ? [extra] : [])]) byId.set(p.id, { ...p, ...byId.get(p.id), phone: p.phone });
    return [...byId.values()];
  }, [list, seen, extra]);
  return { patients, onSearch: setText };
}

export function useAgendaQuickMutations() {
  const qc = useQueryClient();
  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: ["agendaExtras"] }),
    qc.invalidateQueries({ queryKey: ["agendaOnline"] }),
  ]);
  return {
    addPatient: useMutation({ mutationFn: quickPatient, onSuccess: (r) => (r.created ? qc.invalidateQueries({ queryKey: qk.patients }) : undefined) }),
    addBlock: useMutation({ mutationFn: addBlockSeries, onSuccess: refresh }),
    removeBlock: useMutation({ mutationFn: (v: { id: string; following: boolean }) => (v.following ? removeBlockSeries(v.id).then(() => undefined) : removeBlock(v.id)), onSuccess: refresh }),
    saveReminder: useMutation({ mutationFn: saveReminder, onSuccess: refresh }),
    completeReminder: useMutation({ mutationFn: completeReminder, onSuccess: refresh }),
    deleteReminder: useMutation({ mutationFn: deleteReminder, onSuccess: refresh }),
  };
}
