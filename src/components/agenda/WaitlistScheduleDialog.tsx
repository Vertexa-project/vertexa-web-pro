import { useEffect, useState } from "react";

import { Field, FormDialog, NativeSelect } from "@/components/fin/FinUi";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAgendaPros } from "@/hooks/useAgendaOnline";
import { useWaitlistMutations } from "@/hooks/useAgendaE2";
import { agendaErrorText } from "@/lib/domain/agendaOnline";
import { browserLocalToISO as localToISO, isoToBrowserLocal as isoToLocal } from "@/lib/domain/agendaE2";
import { preferenceText, type WaitlistEntry } from "@/lib/domain/agendaE2";
import { pickAttending } from "@/lib/domain/appointmentBooking";

/** Marca a consulta a partir de um item da lista de espera (profissional + data e hora). O servidor confere conflito de horário. */
export function WaitlistScheduleDialog({ clinicId, entry, defaultProfessionalId, suggestedStartISO, onClose, onDone }: {
  clinicId: string; entry: WaitlistEntry | null; defaultProfessionalId: string | null; suggestedStartISO: string | null; onClose: () => void; onDone?: () => void;
}) {
  const { data: pros } = useAgendaPros(clinicId);
  const { schedule } = useWaitlistMutations(clinicId);
  const [picked, setPro] = useState<string | null>(null);
  // só quem atende; sem escolha da pessoa, o sugerido ou o único da clínica
  const pro = picked ?? pickAttending(defaultProfessionalId, pros ?? []) ?? "";
  const [start, setStart] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!entry) return;
    setPro(null); setNotes(""); setError(null); setFe({});
    setStart(suggestedStartISO && new Date(suggestedStartISO).getTime() > Date.now() ? isoToLocal(suggestedStartISO) : "");
  }, [entry, defaultProfessionalId, suggestedStartISO]);

  function submit() {
    if (!entry) return;
    const found: Record<string, string> = {};
    if (!pro) found.pro = "Escolha quem atende.";
    if (!start) found.start = "Informe o dia e a hora.";
    else if (new Date(localToISO(start)).getTime() <= Date.now()) found.start = "O horário precisa ser no futuro.";
    setFe(found);
    if (Object.keys(found).length > 0) return setError(null);
    setError(null);
    schedule.mutate({ id: entry.id, professionalId: pro, startsAt: localToISO(start), endsAt: null, notes: notes.trim() || null }, {
      onSuccess: () => { onDone?.(); onClose(); },
      onError: (e) => setError(agendaErrorText(e)),
    });
  }

  return (
    <FormDialog open={entry !== null} onOpenChange={(o) => (!o ? onClose() : undefined)} title="Marcar consulta" submitLabel="Marcar consulta" pending={schedule.isPending} error={error} onSubmit={submit}
      description={entry ? `${entry.patient_name} · ${entry.service_name ?? "qualquer serviço"} · ${entry.unit_name ?? "qualquer local"} · ${preferenceText(entry)}${entry.duration_min ? ` · ${entry.duration_min} min` : ""}` : undefined}>
      <Field label="Profissional" htmlFor="ws-pro" error={fe.pro}>
        <NativeSelect id="ws-pro" value={pro} onChange={(e) => setPro(e.target.value)}>
          <option value="">Selecione</option>
          {(pros ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </NativeSelect>
      </Field>
      <Field label="Dia e hora" htmlFor="ws-start" error={fe.start}><Input id="ws-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
      <Field label="Observação (opcional)" htmlFor="ws-notes"><Textarea id="ws-notes" rows={2} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    </FormDialog>
  );
}
