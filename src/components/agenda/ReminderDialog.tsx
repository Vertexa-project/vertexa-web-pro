import { useState, type ReactNode } from "react";
import { format, parseISO } from "date-fns";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PatientPicker } from "@/components/agenda/PatientPicker";
import { useAgendaPatients, useAgendaQuickMutations } from "@/hooks/useAgendaQuick";
import { useAgendaPros } from "@/hooks/useAgendaOnline";
import type { CalendarReminder } from "@/lib/domain/agendaExtras";

interface Props {
  onClose: () => void;
  clinicId: string;
  existing: CalendarReminder | null;
  initialStart?: Date | null;
  /** Coluna em que a pessoa clicou na Clínica inteira. */
  defaultProfessionalId?: string | null;
  tabs?: ReactNode;
}

/** Aba Lembrete (Quadro #3428, C17): tarefa interna da equipe, com ou sem paciente. Nada é enviado ao paciente. */
export function ReminderDialog({ onClose, clinicId, existing, initialStart = null, defaultProfessionalId = null, tabs }: Props) {
  const start = existing?.starts_at ? parseISO(existing.starts_at) : existing?.due_on ? parseISO(`${existing.due_on}T09:00`) : (initialStart ?? new Date(new Date().setHours(9, 0, 0, 0)));
  const [title, setTitle] = useState(existing?.title ?? "");
  const [date, setDate] = useState(format(start, "yyyy-MM-dd"));
  const [time, setTime] = useState(format(start, "HH:mm"));
  const [patientId, setPatientId] = useState<string | null>(existing?.patient_id ?? null);
  const [pro, setPro] = useState(existing ? (existing.professional_id ?? "") : (defaultProfessionalId ?? ""));
  const [error, setError] = useState<string | null>(null);
  const pros = useAgendaPros(clinicId).data ?? [];
  const { patients, onSearch } = useAgendaPatients(clinicId, existing?.patient_id ? { id: existing.patient_id, profile: { full_name: existing.patient_name } } : null);
  const m = useAgendaQuickMutations();
  const pending = m.saveReminder.isPending || m.completeReminder.isPending || m.deleteReminder.isPending;
  const fail = (text: string) => ({ onSuccess: onClose, onError: () => setError(text) });

  function save() {
    const at = new Date(`${date}T${time}`);
    if (!title.trim()) return setError("Escreva o lembrete.");
    if (Number.isNaN(at.getTime())) return setError("Informe data e hora.");
    setError(null);
    m.saveReminder.mutate({ clinicId, id: existing?.id ?? null, title, startsAt: at.toISOString(), patientId, professionalId: pro || null }, fail("Não foi possível salvar o lembrete. Tente de novo."));
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{existing ? "Editar lembrete" : "Novo lembrete"}</DialogTitle>
          <DialogDescription>Tarefa interna da equipe. O paciente não recebe nada.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {tabs}
          <div className="space-y-1.5"><Label htmlFor="rm-title">Lembrete <span className="text-destructive">*</span></Label><Input id="rm-title" maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5"><Label htmlFor="rm-date">Data</Label><Input id="rm-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="rm-time">Hora</Label><Input id="rm-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="rm-patient">Paciente (opcional)</Label><PatientPicker id="rm-patient" patients={patients} value={patientId} onChange={setPatientId} onSearch={onSearch} /></div>
          <div className="space-y-1.5">
            <Label htmlFor="rm-pro">Profissional (opcional)</Label>
            <select id="rm-pro" className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm" value={pro} onChange={(e) => setPro(e.target.value)}>
              <option value="">Equipe toda</option>
              {pro && !pros.some((p) => p.id === pro) ? <option value={pro}>Outro profissional</option> : null}
              {pros.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </DialogBody>
        <DialogFooter>
          {existing ? (
            <>
              <Button variant="outline" className="min-h-10 text-destructive" disabled={pending} onClick={() => window.confirm(`Excluir o lembrete "${existing.title}"?`) && m.deleteReminder.mutate(existing.id, fail("Não foi possível excluir o lembrete. Tente de novo."))}>Excluir</Button>
              <Button variant="outline" className="mr-auto min-h-10" disabled={pending} onClick={() => m.completeReminder.mutate(existing.id, fail("Não foi possível concluir o lembrete. Tente de novo."))}>Concluir</Button>
            </>
          ) : null}
          <Button variant="outline" className="min-h-10" onClick={onClose} disabled={pending}>Cancelar</Button>
          <Button className="min-h-10" onClick={save} disabled={pending}>{pending ? "Salvando…" : "Salvar lembrete"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
