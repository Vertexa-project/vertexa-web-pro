import { useEffect, useMemo, useState } from "react";
import { addHours, format, parseISO } from "date-fns";
import { Loader2, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useClinicProfessionals } from "@/hooks/useCurrentProfessional";
import { useCreateAppointment, useDeleteAppointment, useUpdateAppointment } from "@/hooks/useAppointments";
import { useListPatients } from "@/hooks/usePatients";
import type { AppointmentInput } from "@/lib/api/appointments";
import { professionalTypeLabel } from "@/lib/domain/format";
import { TYPE_META } from "@/lib/domain/agenda";
import { whenBR } from "@/lib/domain/agendaOnline";
import { AppointmentSituationPanel } from "@/components/agenda/AppointmentSituationPanel";
import { PublicRequestPanel } from "@/components/agenda/PublicRequestPanel";
import { AppointmentMessagesPanel } from "@/components/agenda/AppointmentMessagesPanel";
import { TeleconsultaPanel } from "@/components/agenda/TeleconsultaPanel";
import { useLocations } from "@/hooks/useAgendaE2";
import type { WaitlistEntry } from "@/lib/domain/agendaE2";
import type { AppointmentSituation, AppointmentType, AppointmentView } from "@/types/db";

const NONE = "none";

function isoToParts(iso: string | null): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const d = parseISO(iso);
  return { date: format(d, "yyyy-MM-dd"), time: format(d, "HH:mm") };
}

function combine(date: string, time: string): string | null {
  if (!date || !time) return null;
  const d = new Date(`${date}T${time}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function todayISODate(): string {
  return format(new Date(), "yyyy-MM-dd");
}

interface FormState {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  patientId: string;
  professionalId: string;
  notes: string;
  type: AppointmentType;
  /** Só ao criar: depois, a situação muda pelos botões da consulta. */
  situation: AppointmentSituation;
  unitId: string;
}

function fromExisting(
  appt: AppointmentView | null,
  defaultProfessionalId: string | null,
  initialStart: Date | null,
  prefill: { patientId: string | null; title: string | null } | null = null,
): FormState {
  if (!appt) {
    // Criar: se veio de um slot do calendário, pré-preenche data/hora dele (+1h de término).
    const base = initialStart;
    return {
      title: prefill?.title ?? "",
      date: base ? format(base, "yyyy-MM-dd") : todayISODate(),
      startTime: base ? format(base, "HH:mm") : "09:00",
      endTime: base ? format(addHours(base, 1), "HH:mm") : "10:00",
      patientId: prefill?.patientId ?? NONE,
      professionalId: defaultProfessionalId ?? NONE,
      notes: "",
      type: "consulta",
      situation: "agendada",
      unitId: NONE,
    };
  }
  const start = isoToParts(appt.starts_at);
  const end = isoToParts(appt.ends_at);
  return {
    title: appt.title,
    date: start.date || todayISODate(),
    startTime: start.time || "09:00",
    endTime: end.time || "",
    patientId: appt.patient_id ?? NONE,
    professionalId: appt.professional_id ?? NONE,
    notes: appt.notes ?? "",
    type: appt.type,
    situation: appt.situation ?? "agendada",
    unitId: appt.unit_id ?? NONE,
  };
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clinicId: string;
  /** Compromisso em edição; null = criar. */
  existing: AppointmentView | null;
  /** Profissional padrão ao criar (o logado). */
  defaultProfessionalId: string | null;
  /** Início pré-selecionado ao criar a partir de um slot do calendário (Sessão 12). */
  initialStart?: Date | null;
  /** Cancelar ou marcar falta libera o horário: avisa a agenda quem está na lista de espera. */
  onSlotFreed?: (appt: AppointmentView, entries: WaitlistEntry[]) => void;
  /** Local já escolhido no filtro da agenda (usado ao criar). */
  defaultUnitId?: string | null;
  /** Paciente/título já preenchidos ao criar (vem do botão Agendar do WhatsApp). */
  prefill?: { patientId: string | null; title: string | null } | null;
}

export function AppointmentDialog({
  open,
  onOpenChange,
  clinicId,
  existing,
  defaultProfessionalId,
  initialStart = null,
  onSlotFreed,
  defaultUnitId = null,
  prefill = null,
}: Props) {
  const [form, setForm] = useState<FormState>(() => fromExisting(existing, defaultProfessionalId, initialStart, prefill));
  const [error, setError] = useState<string | null>(null);
  const create = useCreateAppointment(clinicId);
  const update = useUpdateAppointment(clinicId);
  const del = useDeleteAppointment(clinicId);
  const { data: patients } = useListPatients();
  const { data: professionals } = useClinicProfessionals(clinicId);
  const locations = (useLocations(clinicId).data ?? []).filter((l) => l.is_active || l.id === existing?.unit_id);

  const isEdit = Boolean(existing);
  // situação mudada aqui dentro (Em consulta pela teleconsulta, botões da situação): o cartão e o painel acompanham sem esperar a agenda recarregar
  const [sitOverride, setSitOverride] = useState<{ id: string; situation: AppointmentSituation } | null>(null);
  const shown = useMemo(() => (existing && sitOverride?.id === existing.id ? { ...existing, situation: sitOverride.situation } : existing), [existing, sitOverride]);
  const pending = create.isPending || update.isPending || del.isPending;
  const failed = create.isError || update.isError || del.isError;

  useEffect(() => {
    if (open) {
      const f = fromExisting(existing, defaultProfessionalId, initialStart, prefill);
      if (!existing && defaultUnitId) f.unitId = defaultUnitId;
      setForm(f);
      setError(null);
      create.reset();
      update.reset();
      del.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, existing, defaultProfessionalId, initialStart, defaultUnitId, prefill]);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function handleSubmit() {
    const title = form.title.trim();
    if (!title) {
      setError("Dê um título ao compromisso.");
      return;
    }
    const startsAt = combine(form.date, form.startTime);
    if (!startsAt) {
      setError("Informe data e hora de início.");
      return;
    }
    const endsAt = combine(form.date, form.endTime);
    if (endsAt && endsAt < startsAt) {
      setError("O término deve ser depois do início.");
      return;
    }
    // O calendário (S12.1) exibe a faixa 06:00–23:00; barrar fora dela evita salvar um
    // compromisso que ficaria invisível nas views de tempo (Semana/Dia).
    if (form.startTime < "06:00" || form.startTime >= "23:00") {
      setError("O início deve estar entre 06:00 e 23:00.");
      return;
    }
    if (form.endTime && form.endTime > "23:00") {
      setError("O término deve ser até 23:00.");
      return;
    }
    // Cada consulta pertence a um local: com mais de um local ativo na clínica, é preciso escolher.
    if (locations.filter((l) => l.is_active).length > 1 && form.unitId === NONE) {
      setError("Escolha o local da consulta.");
      return;
    }
    const input: AppointmentInput = {
      clinicId,
      title,
      startsAt,
      endsAt,
      patientId: form.patientId === NONE ? null : form.patientId,
      professionalId: form.professionalId === NONE ? null : form.professionalId,
      notes: form.notes.trim() || null,
      type: form.type,
      situation: form.situation,
      unitId: form.unitId === NONE ? null : form.unitId,
    };
    setError(null);
    const onSuccess = () => onOpenChange(false);
    if (existing) update.mutate({ id: existing.id, input }, { onSuccess });
    else create.mutate(input, { onSuccess });
  }

  function handleDelete() {
    if (!existing) return;
    if (window.confirm(`Excluir "${existing.title}"?`)) {
      del.mutate(existing.id, { onSuccess: () => onOpenChange(false) });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Editar compromisso" : "Novo compromisso"}</DialogTitle>
          <DialogDescription>Agenda interna da clínica. Tudo pode ser editado depois.</DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {existing && existing.origin && existing.origin !== "painel" ? (
            <p className="rounded-md bg-muted p-2 text-sm text-foreground" data-testid="origem-paciente">
              {existing.origin === "paciente" ? "Marcada pelo paciente no app." : existing.origin === "pagina_publica" ? "Agendada pela página pública da clínica." : existing.origin === "importacao" ? "Importada da Doctoralia." : "Marcada pela Recepção a pedido do paciente."}
              {existing.patient_confirmed_at ? " Presença confirmada pelo paciente." : ""}
              {existing.canceled_by === "paciente" ? " Cancelada pelo paciente." : ""}
            </p>
          ) : null}
          {existing?.origin === "pagina_publica" ? <PublicRequestPanel appointmentId={existing.id} clinicId={clinicId} onDiscarded={() => setSitOverride({ id: existing.id, situation: "cancelada_profissional" })} /> : null}
          {existing?.notice_accepted_at ? (
            <p className="rounded-md bg-muted p-2 text-sm text-foreground" data-testid="aceite-orientacoes">
              O paciente leu e aceitou as orientações em {whenBR(existing.notice_accepted_at)}.
              {existing.notice_accepted_text ? <span className="mt-1 block break-words text-xs text-muted-foreground">“{existing.notice_accepted_text}”</span> : null}
            </p>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="ap-title">
              Título <span className="text-destructive">*</span>
            </Label>
            <Input
              id="ap-title"
              value={form.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder="Ex.: Consulta de retorno"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="ap-date">Data</Label>
              <Input id="ap-date" type="date" value={form.date} onChange={(e) => set("date", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ap-start">Início</Label>
              <Input id="ap-start" type="time" min="06:00" max="23:00" value={form.startTime} onChange={(e) => set("startTime", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ap-end">Término</Label>
              <Input id="ap-end" type="time" min="06:00" max="23:00" value={form.endTime} onChange={(e) => set("endTime", e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ap-patient">Paciente</Label>
              {isEdit ? (
                <p id="ap-patient" className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
                  {existing?.patient_name ?? (existing?.patient_id ? "Paciente" : "Sem paciente")}
                </p>
              ) : (
              <Select value={form.patientId} onValueChange={(v) => set("patientId", v)}>
                <SelectTrigger id="ap-patient">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sem paciente</SelectItem>
                  {(patients ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.profile?.full_name ?? "Sem nome"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ap-prof">Profissional</Label>
              <Select value={form.professionalId} onValueChange={(v) => set("professionalId", v)}>
                <SelectTrigger id="ap-prof">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sem profissional</SelectItem>
                  {(professionals ?? []).map((pr) => (
                    <SelectItem key={pr.id} value={pr.id}>
                      {pr.fullName ?? "Profissional"} · {professionalTypeLabel(pr.type)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ap-type">Tipo</Label>
              <Select value={form.type} onValueChange={(v) => set("type", v as AppointmentType)}>
                <SelectTrigger id="ap-type">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(TYPE_META) as AppointmentType[]).map((t) => (
                    <SelectItem key={t} value={t}>
                      {TYPE_META[t].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ap-unit">Local</Label>
              <Select value={form.unitId} onValueChange={(v) => set("unitId", v)}>
                <SelectTrigger id="ap-unit">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sem local</SelectItem>
                  {locations.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name}{l.is_telemedicine ? " (online)" : ""}{l.is_active ? "" : " (inativo)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {isEdit && existing ? (
            <div className="min-w-0 space-y-3">
              <TeleconsultaPanel appointment={shown ?? existing} clinicId={clinicId} online={Boolean(locations.find((l) => l.id === existing.unit_id)?.is_telemedicine)} onSituation={(s) => setSitOverride({ id: existing.id, situation: s })} />
              <AppointmentSituationPanel appointment={shown ?? existing} clinicId={clinicId} onFreed={(entries) => onSlotFreed?.(existing, entries)} onChanged={(s) => setSitOverride({ id: existing.id, situation: s })} />
              <AppointmentMessagesPanel appointmentId={existing.id} clinicId={clinicId} />
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="ap-situation">Situação</Label>
              <Select value={form.situation} onValueChange={(v) => set("situation", v as AppointmentSituation)}>
                <SelectTrigger id="ap-situation">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="agendada">Agendada</SelectItem>
                  <SelectItem value="confirmada">Confirmada</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="ap-notes">Observações</Label>
            <Textarea
              id="ap-notes"
              rows={3}
              value={form.notes}
              onChange={(e) => set("notes", e.target.value)}
              placeholder="Pauta, preparo, lembretes…"
            />
          </div>

          {error || failed ? (
            <p className="text-sm text-destructive" role="alert">
              {error ?? "Não foi possível salvar o compromisso. Tente novamente."}
            </p>
          ) : null}
        </DialogBody>

        <DialogFooter>
          {isEdit ? (
            <Button
              variant="outline"
              className="mr-auto text-destructive hover:text-destructive"
              onClick={handleDelete}
              disabled={pending}
            >
              {del.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Excluir
            </Button>
          ) : null}
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={handleSubmit} disabled={pending}>
            {pending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Salvando…
              </>
            ) : isEdit ? (
              "Salvar alterações"
            ) : (
              "Criar compromisso"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
