import { useEffect, useMemo, useState, type ReactNode } from "react";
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
import { DELETE_DENIED } from "@/lib/api/appointments";
import { useCreateAppointment, useDeleteAppointment, useUpdateAppointment } from "@/hooks/useAppointments";
import { useAgendaPatients, useAgendaQuickMutations } from "@/hooks/useAgendaQuick";
import type { AppointmentInput } from "@/lib/api/appointments";
import { TYPE_META } from "@/lib/domain/agenda";
import { whenBR } from "@/lib/domain/agendaOnline";
import { AppointmentSituationPanel } from "@/components/agenda/AppointmentSituationPanel";
import { PatientPicker, type PickerPatient } from "@/components/agenda/PatientPicker";
import { DuplicatePhoneWarning, QuickPatientFields } from "@/components/agenda/QuickPatientFields";
import type { QuickPatientResult } from "@/lib/api/agendaQuick";
import { agendaErrorText, EMPTY_QUICK, quickPatientError, type QuickPatient } from "@/lib/domain/quickPatient";
import { PublicRequestPanel } from "@/components/agenda/PublicRequestPanel";
import { AppointmentMessagesPanel } from "@/components/agenda/AppointmentMessagesPanel";
import { TeleconsultaPanel } from "@/components/agenda/TeleconsultaPanel";
import { useLocations } from "@/hooks/useAgendaE2";
import { useRoomBusy, useRooms } from "@/hooks/useClinicRooms";
import { roomOptions } from "@/lib/domain/clinicRooms";
import { useAgendaPros, useAgendaServices } from "@/hooks/useAgendaOnline";
import { addDaysSameTime, appointmentTitle, endAfter, PAYMENT_METHOD_LABEL, PAYMENT_STATUS_LABEL, pickAttending, REPEAT_OPTIONS, servicePrice, shiftEnd } from "@/lib/domain/appointmentBooking";
import { centsToInput, parseBRL } from "@/lib/domain/finance";
import type { WaitlistEntry } from "@/lib/domain/agendaE2";
import type { AppointmentSituation, AppointmentType, AppointmentView, PaymentMethod, PaymentStatus } from "@/types/db";

const NONE = "none" as const;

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
  roomId: string;
  serviceId: string;
  price: string;
  paymentStatus: PaymentStatus | typeof NONE;
  paymentMethod: PaymentMethod | typeof NONE;
  repeat: number[];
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
      roomId: NONE,
      serviceId: NONE,
      price: "",
      paymentStatus: NONE,
      paymentMethod: NONE,
      repeat: [],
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
    roomId: appt.room_id ?? NONE,
    serviceId: appt.service_id ?? NONE,
    price: centsToInput(appt.price_cents),
    paymentStatus: appt.payment_status ?? NONE,
    paymentMethod: appt.payment_method ?? NONE,
    repeat: [],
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
  /** Abas Consulta, Bloqueio e Lembrete (só ao criar). */
  tabs?: ReactNode;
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
  tabs = null,
}: Props) {
  const [form, setForm] = useState<FormState>(() => fromExisting(existing, defaultProfessionalId, initialStart, prefill));
  const [error, setError] = useState<string | null>(null);
  const create = useCreateAppointment(clinicId);
  const update = useUpdateAppointment(clinicId);
  const del = useDeleteAppointment(clinicId);
  // paciente novo (cadastro rápido): nulo = buscando um que já existe
  const [newPatient, setNewPatient] = useState<QuickPatient | null>(null);
  const [duplicates, setDuplicates] = useState<QuickPatientResult["duplicates"] | null>(null);
  const [registered, setRegistered] = useState<PickerPatient | null>(null);
  const { patients, onSearch } = useAgendaPatients(clinicId, registered, open && !existing ? (prefill?.patientId ?? null) : null);
  const { addPatient } = useAgendaQuickMutations();
  const pros = useAgendaPros(clinicId).data;
  const services = useAgendaServices(clinicId).data ?? [];
  const locations = (useLocations(clinicId).data ?? []).filter((l) => l.is_active || l.id === existing?.unit_id);

  const isEdit = Boolean(existing);
  // situação mudada aqui dentro (Em consulta pela teleconsulta, botões da situação): o cartão e o painel acompanham sem esperar a agenda recarregar
  const [sitOverride, setSitOverride] = useState<{ id: string; situation: AppointmentSituation } | null>(null);
  const shown = useMemo(() => (existing && sitOverride?.id === existing.id ? { ...existing, situation: sitOverride.situation } : existing), [existing, sitOverride]);
  const pending = create.isPending || update.isPending || del.isPending || addPatient.isPending;
  const failed = create.isError || update.isError || del.isError;

  useEffect(() => {
    if (open) {
      const f = fromExisting(existing, defaultProfessionalId, initialStart, prefill);
      if (!existing && defaultUnitId) f.unitId = defaultUnitId;
      setForm(f);
      setError(null);
      setNewPatient(null);
      setDuplicates(null);
      create.reset();
      update.reset();
      del.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, existing, defaultProfessionalId, initialStart, defaultUnitId, prefill]);

  // Só quem atende recebe consulta: a Recepção não entra como profissional dela mesma.
  const [proTouched, setProTouched] = useState(false);
  useEffect(() => { if (open) setProTouched(false); }, [open, existing, defaultProfessionalId, initialStart]);
  const autoPro = !existing && pros ? pickAttending(defaultProfessionalId, pros, services.find((s) => s.id === form.serviceId)?.professional_ids) : undefined;
  useEffect(() => {
    if (open && !proTouched && autoPro !== undefined) setForm((f) => (f.professionalId === (autoPro ?? NONE) ? f : { ...f, professionalId: autoPro ?? NONE }));
  }, [open, proTouched, autoPro]);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  /** Escolher o serviço preenche valor e término; o que a pessoa já digitou no valor fica. O título sai ao salvar, com o nome do paciente. */
  function pickService(id: string) {
    const next = services.find((s) => s.id === id);
    setForm((f) => {
      const unit = f.unitId === NONE ? null : f.unitId;
      const before = centsToInput(servicePrice(services.find((s) => s.id === f.serviceId), unit));
      const untouched = f.price.trim() === "" || f.price === before;
      return { ...f, serviceId: id, price: untouched ? centsToInput(servicePrice(next, unit)) : f.price, endTime: endAfter(f.startTime, next?.duration_min) ?? f.endTime };
    });
  }
  /** Mudar o início leva o término junto, com a mesma duração. */
  function pickStart(start: string) {
    setForm((f) => ({ ...f, startTime: start, endTime: shiftEnd(f.startTime, f.endTime, start) }));
  }
  const unit = locations.find((l) => l.id === form.unitId);
  const onlineUnits = locations.filter((l) => l.is_telemedicine && l.is_active);
  const officeUnits = locations.filter((l) => !l.is_telemedicine && l.is_active);
  /** Presencial ou telemedicina: escolhe o local quando só há um daquele tipo. */
  function pickModality(online: boolean) {
    const options = online ? onlineUnits : officeUnits;
    if (unit && Boolean(unit.is_telemedicine) === online) return;
    set("unitId", options.length === 1 ? options[0].id : NONE);
  }
  // um só consultório: já vem escolhido (o paciente novo é marcado sem parar no local)
  const onlyOffice = !existing && officeUnits.length === 1 ? officeUnits[0].id : null;
  useEffect(() => {
    if (open && onlyOffice) setForm((f) => (f.unitId === NONE ? { ...f, unitId: onlyOffice } : f));
  }, [open, onlyOffice]);

  // sala: só aparece para clínica que cadastrou salas
  const rooms = useRooms(clinicId).data ?? [];
  const roomChoices = roomOptions(rooms, form.unitId === NONE ? null : form.unitId, existing?.room_id ?? null);
  const roomId = roomChoices.some((r) => r.id === form.roomId) ? form.roomId : NONE;
  const moneyHidden = Boolean(existing?.money_hidden);
  const startISO = combine(form.date, form.startTime);
  const endISO = combine(form.date, form.endTime);
  const slotDays = [0, ...(existing ? [] : form.repeat)];
  const busy = useRoomBusy(clinicId, open && roomId !== NONE && startISO ? roomId : null,
    startISO ? slotDays.map((d) => (d ? addDaysSameTime(startISO, d) : startISO)) : [],
    slotDays.map((d) => (endISO && d ? addDaysSameTime(endISO, d) : endISO)), existing?.id ?? null).data ?? [];

  const repeatStart = combine(form.date, form.startTime);
  const repeatText = repeatStart && form.repeat.length ? `Cria também em ${[...form.repeat].sort((a, b) => a - b).map((d) => format(parseISO(addDaysSameTime(repeatStart, d)), "dd/MM/yyyy")).join(", ")}, no mesmo horário.` : "";

  const takePatient = (id: string, name: string) => {
    setRegistered({ id, phone: newPatient?.phone ?? null, profile: { full_name: name } });
    set("patientId", id);
    setNewPatient(null);
    setDuplicates(null);
  };

  function handleSubmit(allowDuplicate = false) {
    const patientName = newPatient ? newPatient.name.trim() : (existing?.patient_name ?? patients.find((p) => p.id === form.patientId)?.profile?.full_name ?? "");
    const serviceName = services.find((s) => s.id === form.serviceId)?.name;
    const title = appointmentTitle(form.title, serviceName, TYPE_META[form.type].label, patientName);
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
    const priceCents = form.price.trim() ? parseBRL(form.price) : null;
    if (form.price.trim() && priceCents == null) {
      setError("Valor inválido. Use, por exemplo, 350,00.");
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
      serviceId: form.serviceId === NONE ? null : form.serviceId,
      // sem acesso ao valor desta consulta: não manda (senão apagaria o que não apareceu)
      ...(moneyHidden ? {} : {
        priceCents,
        paymentStatus: form.paymentStatus === NONE ? null : form.paymentStatus,
        paymentMethod: form.paymentMethod === NONE ? null : form.paymentMethod,
      }),
      ...(rooms.length > 0 ? { roomId: roomId === NONE ? null : roomId } : {}),
      ...(existing ? {} : { repeatDays: form.repeat }),
    };
    const patientError = newPatient ? quickPatientError(newPatient) : null;
    if (patientError) {
      setError(patientError);
      return;
    }
    setError(null);
    setDuplicates(null);
    const onSuccess = () => onOpenChange(false);
    if (existing) update.mutate({ id: existing.id, input }, { onSuccess });
    else if (!newPatient) create.mutate(input, { onSuccess });
    else
      addPatient.mutate(
        { clinicId, patient: newPatient, professionalId: input.professionalId, allowDuplicate },
        {
          onSuccess: (r) => {
            if (!r.created || !r.id) return setDuplicates(r.duplicates);
            // daqui em diante é paciente cadastrado: se o compromisso falhar, tentar de novo não duplica
            takePatient(r.id, newPatient.name.trim());
            create.mutate({ ...input, patientId: r.id }, { onSuccess });
          },
          onError: (e) => setError(agendaErrorText(e, "Não foi possível cadastrar o paciente. Tente novamente.")),
        },
      );
  }

  function handleDelete() {
    if (!existing) return;
    if (window.confirm(`Excluir "${existing.title}"?`)) {
      setError(null);
      del.mutate(existing.id, { onSuccess: () => onOpenChange(false), onError: (e) => setError(e instanceof Error && e.message === DELETE_DENIED ? DELETE_DENIED : "Não foi possível excluir. Tente novamente.") });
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
          {isEdit ? null : tabs}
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
              Título
            </Label>
            <Input
              id="ap-title"
              value={form.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder="Em branco: serviço ou tipo e o paciente"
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
              <Input id="ap-start" type="time" min="06:00" max="23:00" value={form.startTime} onChange={(e) => pickStart(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ap-end">Término</Label>
              <Input id="ap-end" type="time" min="06:00" max="23:00" value={form.endTime} onChange={(e) => set("endTime", e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ap-patient" className="block">Paciente</Label>
              {isEdit ? (
                <p id="ap-patient" className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
                  {existing?.patient_name ?? (existing?.patient_id ? "Paciente" : "Sem paciente")}
                </p>
              ) : (
              <>
                {newPatient ? null : <PatientPicker id="ap-patient" patients={patients} value={form.patientId === NONE ? null : form.patientId} onChange={(v) => set("patientId", v ?? NONE)} onSearch={onSearch} />}
                <Button type="button" variant="outline" size="sm" className="min-h-10" onClick={() => { setNewPatient(newPatient ? null : EMPTY_QUICK); setDuplicates(null); set("patientId", NONE); }}>
                  {newPatient ? "Buscar paciente já cadastrado" : "Novo paciente"}
                </Button>
              </>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ap-prof">Profissional</Label>
              <Select value={form.professionalId} onValueChange={(v) => { setProTouched(true); set("professionalId", v); }}>
                <SelectTrigger id="ap-prof">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sem profissional</SelectItem>
                  {existing && form.professionalId !== NONE && !(pros ?? []).some((pr) => pr.id === form.professionalId) ? (
                    <SelectItem value={form.professionalId}>{existing.professional_name ?? "Outro profissional"}</SelectItem>
                  ) : null}
                  {(pros ?? []).map((pr) => <SelectItem key={pr.id} value={pr.id}>{pr.name}</SelectItem>)}
                </SelectContent>
              </Select>
              {!isEdit && pros && form.professionalId === NONE ? <p className="text-xs text-muted-foreground">Escolha quem vai atender: o nome aparece para o paciente.</p> : null}
            </div>
          </div>

          {newPatient ? <QuickPatientFields value={newPatient} onChange={(v) => { setNewPatient(v); setDuplicates(null); }} /> : null}
          {duplicates ? <DuplicatePhoneWarning duplicates={duplicates} disabled={pending} onUse={takePatient} onAnyway={() => handleSubmit(true)} /> : null}

          {onlineUnits.length > 0 || unit?.is_telemedicine ? (
            <div role="group" aria-label="Atendimento" className="space-y-1.5">
              <div className="flex flex-wrap gap-2">
                {[false, true].map((online) => (
                  <Button key={String(online)} type="button" size="sm" className="min-h-10" variant={unit && Boolean(unit.is_telemedicine) === online ? "default" : "outline"} aria-pressed={Boolean(unit) && Boolean(unit?.is_telemedicine) === online} onClick={() => pickModality(online)}>
                    {online ? "Telemedicina" : "Presencial"}
                  </Button>
                ))}
              </div>
              {unit?.is_telemedicine && !isEdit ? <p className="text-xs text-muted-foreground">O link da sala de vídeo é criado ao salvar e fica dentro do compromisso.</p> : null}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Para telemedicina, cadastre um local de teleconsulta em Agenda, aba Locais.</p>
          )}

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

          {roomChoices.length > 0 ? (
            <div className="space-y-1.5">
              <Label htmlFor="ap-room">Sala (opcional)</Label>
              <Select value={roomId} onValueChange={(v) => setForm((f) => ({ ...f, roomId: v, unitId: rooms.find((r) => r.id === v)?.unit_id ?? f.unitId }))}>
                <SelectTrigger id="ap-room"><SelectValue placeholder="Selecione" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sem sala</SelectItem>
                  {roomChoices.map((r) => (
                    <SelectItem key={r.id} value={r.id}>{r.name}{form.unitId === NONE && locations.length > 1 ? ` · ${locations.find((l) => l.id === r.unit_id)?.name ?? ""}` : ""}{r.is_active ? "" : " (desativada)"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {busy.length > 0 ? (
                <p role="alert" className="rounded-md border border-diet/40 bg-diet-bg px-3 py-2 text-sm text-diet">
                  Atenção: a sala já está ocupada em {busy.map((b) => `${format(parseISO(b.starts_at), "dd/MM HH:mm")}${b.ends_at ? `–${format(parseISO(b.ends_at), "HH:mm")}` : ""}${b.professional_name ? ` (${b.professional_name})` : ""}`).join(", ")}. Você pode salvar mesmo assim.
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ap-service">Serviço</Label>
              <Select value={form.serviceId} onValueChange={pickService}>
                <SelectTrigger id="ap-service"><SelectValue placeholder="Selecione" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sem serviço</SelectItem>
                  {form.serviceId !== NONE && !services.some((s) => s.id === form.serviceId) ? <SelectItem value={form.serviceId}>Serviço desativado</SelectItem> : null}
                  {services.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {moneyHidden ? null : (
              <>
              <div className="space-y-1.5">
                <Label htmlFor="ap-price">Valor (R$)</Label>
                <Input id="ap-price" inputMode="decimal" placeholder="Ex.: 350,00" value={form.price} onChange={(e) => set("price", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ap-pay">Pagamento</Label>
                <Select value={form.paymentStatus} onValueChange={(v) => set("paymentStatus", v as FormState["paymentStatus"])}>
                  <SelectTrigger id="ap-pay"><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Não informado</SelectItem>
                    {(Object.keys(PAYMENT_STATUS_LABEL) as PaymentStatus[]).map((k) => <SelectItem key={k} value={k}>{PAYMENT_STATUS_LABEL[k]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ap-method">Forma</Label>
                <Select value={form.paymentMethod} onValueChange={(v) => set("paymentMethod", v as FormState["paymentMethod"])}>
                  <SelectTrigger id="ap-method"><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Não informada</SelectItem>
                    {(Object.keys(PAYMENT_METHOD_LABEL) as PaymentMethod[]).map((k) => <SelectItem key={k} value={k}>{PAYMENT_METHOD_LABEL[k]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              </>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{moneyHidden ? "Valor e pagamento desta consulta aparecem só para quem atende e para quem cuida da agenda ou do financeiro." : "O pagamento aqui é só controle da agenda. Para lançar no caixa, use o Financeiro."}</p>

          {isEdit ? null : (
            <div role="group" aria-labelledby="ap-repeat" className="space-y-1.5">
              <p id="ap-repeat" className="text-sm font-medium">Repetir também em</p>
              <div className="flex flex-wrap gap-2">
                {REPEAT_OPTIONS.map((d) => (
                  <Button key={d} type="button" size="sm" className="min-h-10" variant={form.repeat.includes(d) ? "default" : "outline"} aria-pressed={form.repeat.includes(d)} onClick={() => set("repeat", form.repeat.includes(d) ? form.repeat.filter((x) => x !== d) : [...form.repeat, d])}>{d} dias</Button>
                ))}
              </div>
              {repeatText ? <p role="status" className="text-xs text-muted-foreground">{repeatText}</p> : null}
            </div>
          )}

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

        </DialogBody>

        {/* fora da parte que rola: o motivo fica sempre à vista, ao lado do botão */}
        {error || failed ? (
          <p className="shrink-0 border-t px-6 py-3 text-sm font-medium text-destructive" role="alert">
            {error ?? (String((update.error as { message?: string } | null)?.message ?? "").includes("MONEY_LOCKED")
              ? "Esta consulta tem valor lançado por outro profissional: só ele, o administrador ou a Recepção podem trocar quem atende."
              : "Não foi possível salvar o compromisso. Tente novamente.")}
          </p>
        ) : null}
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
          <Button onClick={() => handleSubmit()} disabled={pending}>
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
