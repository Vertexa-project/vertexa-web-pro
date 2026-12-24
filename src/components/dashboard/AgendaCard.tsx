import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarPlus, Loader2 } from "lucide-react";

import { AppointmentDialog } from "./AppointmentDialog";
import { agendaItemClasses } from "./agendaEventClasses";
import { BlockDialog } from "@/components/agenda/BlockDialog";
import { ClinicDayGrid } from "@/components/agenda/ClinicDayGrid";
import { EntryTabs, type EntryTab } from "@/components/agenda/EntryTabs";
import { ReminderDialog } from "@/components/agenda/ReminderDialog";
import { useCalendarExtras } from "@/hooks/useAgendaQuick";
import { useAgendaPros, useAgendaServices } from "@/hooks/useAgendaOnline";
import { useRooms } from "@/hooks/useClinicRooms";
import { extrasToItems, matchesProfessional } from "@/lib/domain/agendaExtras";
import { matchesAgenda } from "@/lib/domain/clinicRooms";
import { WaitlistFreedDialog } from "@/components/agenda/WaitlistFreedDialog";
import { IntegrationsMenu } from "@/components/calendar/IntegrationsMenu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useAgenda, useUpdateAppointment } from "@/hooks/useAppointments";
import { useLocations, useTeleIds } from "@/hooks/useAgendaE2";
import type { AppointmentInput } from "@/lib/api/appointments";
import { GOOGLE_META, SITUATION_LEGEND, SITUATION_META, SITUATION_ORDER, TYPE_LEGEND, situationOf } from "@/lib/domain/agenda";
import type { WaitlistEntry } from "@/lib/domain/agendaE2";
import type { AgendaItem, AppointmentSituation, AppointmentView } from "@/types/db";

// FullCalendar é pesado (~300 KB gzip) → carregado sob demanda, fora do bundle do Dashboard.
const AgendaCalendar = lazy(() => import("./AgendaCalendar"));

function googleEventWhen(item: AgendaItem): string {
  if (item.all_day) return `Dia inteiro · ${format(parseISO(item.starts_at), "dd/MM/yyyy", { locale: ptBR })}`;
  const start = format(parseISO(item.starts_at), "dd/MM/yyyy HH:mm", { locale: ptBR });
  const end = item.ends_at ? format(parseISO(item.ends_at), "HH:mm") : null;
  return end ? `${start}–${end}` : start;
}

function plural(n: number, singular: string, pluralForm: string): string {
  return `${n} ${n === 1 ? singular : pluralForm}`;
}

/** Resumo da faixa visível (deriva dos eventos já carregados — não inventa). */
function summaryText(s: { internal: number; bySituation: Record<AppointmentSituation, number>; google: number }): string {
  if (s.internal === 0 && s.google === 0) return "Sem compromissos nesta faixa.";
  const parts: string[] = [];
  if (s.internal > 0) {
    parts.push(plural(s.internal, "compromisso", "compromissos"));
    for (const k of SITUATION_ORDER) if (s.bySituation[k] > 0) parts.push(`${s.bySituation[k]} ${SITUATION_META[k].label.toLowerCase()}`);
  }
  if (s.google > 0) parts.push(`${s.google} no Google`);
  return parts.join(" · ");
}

function Legend({ title, items }: { title: string; items: { key: string; label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="font-medium text-muted-foreground">{title}:</span>
      {items.map((it) => (
        <span key={it.key} className="inline-flex items-center gap-1.5 text-muted-foreground">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: it.color }} aria-hidden />
          {it.label}
        </span>
      ))}
    </div>
  );
}

/**
 * Agenda do Dashboard (Sessão 12) — calendário FullCalendar (Mês/Semana/Dia/Lista) que mescla a
 * agenda INTERNA (CRUD da S6, com tipo/status e cor) e os eventos do GOOGLE (S10, read-only, laranja).
 * A busca é RANGE-DRIVEN (datesSet → faixa visível). Integrações ficam num dropdown no topo (S12).
 */
export function AgendaCard({
  clinicId,
  defaultProfessionalId,
  viaRpc = false,
  prefill = null,
  wholeClinic = false,
}: {
  clinicId: string | null;
  defaultProfessionalId: string | null;
  /** Recepção e Gestor: lista pela RPC da equipe (com nomes). */
  viaRpc?: boolean;
  /** Abre o «Novo compromisso» já com paciente e/ou título (botão Agendar do WhatsApp, Quadro #2577). */
  prefill?: { patientId: string | null; title: string | null } | null;
  /** Quem vê a agenda de todos: libera a "Clínica inteira" e o bloqueio da clínica toda. */
  wholeClinic?: boolean;
}) {
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<AppointmentView | null>(null);
  const [createStart, setCreateStart] = useState<Date | null>(null);
  const [googleView, setGoogleView] = useState<AgendaItem | null>(null);
  const [unitFilter, setUnitFilter] = useState<string>("todos");
  // nulo = o padrão do perfil: quem não vê a clínica toda começa nas próprias consultas
  const [profChoice, setProfFilter] = useState<string | null>(null);
  const profFilter = profChoice ?? (!wholeClinic && defaultProfessionalId ? defaultProfessionalId : "todos");
  const [serviceFilter, setServiceFilter] = useState<string>("todos");
  const [roomFilter, setRoomFilter] = useState<string>("todos");
  const services = useAgendaServices(clinicId).data ?? [];
  const roomsData = useRooms(clinicId).data;
  const rooms = useMemo(() => roomsData ?? [], [roomsData]);
  const [freed, setFreed] = useState<{ appt: AppointmentView; entries: WaitlistEntry[] } | null>(null);
  const locationsData = useLocations(clinicId).data;
  const locations = useMemo(() => locationsData ?? [], [locationsData]);
  const [view, setView] = useState<"calendario" | "clinica">("calendario");
  const [day, setDay] = useState(() => new Date());
  const [entryTab, setEntryTab] = useState<EntryTab>("consulta");
  const [createProf, setCreateProf] = useState<string | null>(null);
  const [extraOpen, setExtraOpen] = useState<AgendaItem | null>(null);
  const agendaPros = useAgendaPros(clinicId).data;
  const columnsPros = useMemo(
    () => (agendaPros ?? []).filter((p) => profFilter === "todos" || p.id === profFilter).map((p) => ({ id: p.id, name: p.name })),
    [agendaPros, profFilter],
  );
  const proNames = useMemo(() => Object.fromEntries((agendaPros ?? []).map((p) => [p.id, p.name])), [agendaPros]);
  const clinicView = wholeClinic && view === "clinica";
  const activeRange = useMemo(() => {
    if (!clinicView) return range;
    const from = new Date(day.getFullYear(), day.getMonth(), day.getDate());
    return { from: from.toISOString(), to: new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).toISOString() };
  }, [clinicView, day, range]);
  const unitNames = useMemo(() => Object.fromEntries(locations.map((l) => [l.id, l.is_telemedicine ? `${l.name} (online)` : l.name])), [locations]);

  const { items: allItems, isFetching, isError, googleError, refetch } = useAgenda(
    clinicId,
    defaultProfessionalId,
    activeRange?.from ?? null,
    activeRange?.to ?? null,
    viaRpc,
  );
  const extras = useCalendarExtras(clinicId, activeRange?.from ?? null, activeRange?.to ?? null);
  const teleData = useTeleIds(clinicId, activeRange?.from ?? null, activeRange?.to ?? null).data;
  // telemedicina: tem sala de vídeo ou está num local de teleconsulta
  const teleIds = useMemo<ReadonlySet<string>>(() => {
    const online = new Set(locations.filter((l) => l.is_telemedicine).map((l) => l.id));
    return new Set([...(teleData ?? []), ...allItems.filter((i) => i.appointment?.unit_id && online.has(i.appointment.unit_id)).map((i) => i.appointment!.id)]);
  }, [teleData, allItems, locations]);
  const update = useUpdateAppointment(clinicId ?? "none");
  // Filtros por profissional, serviço, sala e local: "todos", um deles ou "sem".
  const items = useMemo(() => {
    const f = { unit: unitFilter, professional: profFilter, service: serviceFilter, room: roomFilter };
    const filtered = allItems.filter((it) => matchesAgenda(it, f, defaultProfessionalId));
    // bloqueio e lembrete não têm local, serviço nem sala: aparecem com qualquer um desses filtros
    return [...filtered, ...extrasToItems(extras.data, proNames).filter((it) => matchesProfessional(it, profFilter))];
  }, [allItems, unitFilter, profFilter, serviceFilter, roomFilter, defaultProfessionalId, extras.data, proNames]);

  const onRangeChange = useCallback((from: string, to: string) => {
    setRange((prev) => (prev && prev.from === from && prev.to === to ? prev : { from, to }));
  }, []);

  const [dialogPrefill, setDialogPrefill] = useState<{ patientId: string | null; title: string | null } | null>(null);
  useEffect(() => {
    if (!prefill || !clinicId) return;
    setEditing(null);
    setCreateStart(null);
    setDialogPrefill(prefill);
    setEntryTab("consulta");
    setCreateProf(null);
    setDialogOpen(true);
  }, [prefill, clinicId]);

  function openCreate() {
    setDialogPrefill(null);
    setEditing(null);
    setCreateStart(null);
    setEntryTab("consulta");
    setCreateProf(null);
    setDialogOpen(true);
  }
  const onCreateAt = useCallback((start: Date, allDay: boolean, professionalId: string | null = null) => {
    // Slot de mês/all-day não tem hora → ancora às 09:00 do dia clicado.
    const base = allDay
      ? new Date(start.getFullYear(), start.getMonth(), start.getDate(), 9, 0, 0)
      : start;
    setEditing(null);
    setCreateStart(base);
    setEntryTab("consulta");
    setCreateProf(professionalId);
    setDialogOpen(true);
  }, []);
  const onSelectInternal = useCallback((appt: AppointmentView) => {
    setCreateStart(null);
    setEditing(appt);
    setEntryTab("consulta");
    setDialogOpen(true);
  }, []);
  const onSelectGoogle = useCallback((item: AgendaItem) => setGoogleView(item), []);

  // Remarcar via arrastar/redimensionar (só interno). Retorna a Promise da mutação;
  // se rejeitar, o AgendaCalendar reverte o movimento na própria UI do FullCalendar.
  const onMoveInternal = useCallback(
    (appt: AppointmentView, startISO: string, endISO: string | null) => {
      const input: AppointmentInput = {
        clinicId: appt.clinic_id,
        title: appt.title,
        startsAt: startISO,
        endsAt: endISO,
        patientId: appt.patient_id,
        professionalId: appt.professional_id,
        notes: appt.notes,
        type: appt.type,
        unitId: appt.unit_id ?? null,
      };
      return update.mutateAsync({ id: appt.id, input });
    },
    [update],
  );

  // Resumo da faixa visível (recalcula quando items muda — i.e., a cada datesSet/refetch).
  const summary = useMemo(() => {
    const bySituation = Object.fromEntries(SITUATION_ORDER.map((k) => [k, 0])) as Record<AppointmentSituation, number>;
    const s = { internal: 0, bySituation, google: 0 };
    for (const it of items) {
      if (it.source === "google") {
        s.google += 1;
        continue;
      }
      if (it.source !== "internal") continue;
      s.internal += 1;
      if (it.appointment) bySituation[situationOf(it.appointment)] += 1;
    }
    return s;
  }, [items]);

  const typeLegend = [
    ...TYPE_LEGEND.map((t) => ({ key: t.key as string, label: t.label, color: t.color })),
    { key: "google", label: GOOGLE_META.label, color: GOOGLE_META.color },
  ];
  const statusLegend = SITUATION_LEGEND.map((s) => ({ key: s.key, label: s.label, color: s.color }));

  return (
    <Card className="flex flex-col">
      <CardHeader className="gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <CardTitle>Agenda</CardTitle>
          {/* Resumo da faixa visível (densidade útil) — número + rótulo, discreto. */}
          <p className="tnum text-xs text-muted-foreground">{summaryText(summary)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {wholeClinic ? (
            <div role="group" aria-label="Visão da agenda" className="flex gap-1">
              {([["calendario", "Calendário"], ["clinica", "Clínica inteira"]] as const).map(([k, label]) => (
                <Button key={k} type="button" size="sm" className="min-h-10" variant={view === k ? "default" : "outline"} aria-pressed={view === k} onClick={() => setView(k)}>{label}</Button>
              ))}
            </div>
          ) : null}
          {!wholeClinic && (agendaPros ?? []).some((p) => p.id === defaultProfessionalId) ? (
            <select aria-label="Filtrar por profissional" className="h-10 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm" value={profFilter} onChange={(e) => setProfFilter(e.target.value)}>
              <option value={defaultProfessionalId ?? ""}>Só as minhas consultas</option>
              <option value="todos">Minhas e de pacientes compartilhados</option>
            </select>
          ) : (agendaPros ?? []).length > 1 ? (
            <select aria-label="Filtrar por profissional" className="h-10 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm" value={profFilter} onChange={(e) => setProfFilter(e.target.value)}>
              <option value="todos">Todos os profissionais</option>
              {(agendaPros ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              <option value="sem">Sem profissional</option>
            </select>
          ) : null}
          {services.length > 0 ? (
            <select aria-label="Filtrar por serviço" className="h-10 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm" value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)}>
              <option value="todos">Todos os serviços</option>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              <option value="sem">Sem serviço</option>
            </select>
          ) : null}
          {rooms.length > 0 ? (
            <select aria-label="Filtrar por sala" className="h-10 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm" value={roomFilter} onChange={(e) => setRoomFilter(e.target.value)}>
              <option value="todos">Todas as salas</option>
              {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}{locations.length > 1 ? ` · ${unitNames[r.unit_id] ?? ""}` : ""}{r.is_active ? "" : " (desativada)"}</option>)}
              <option value="sem">Sem sala</option>
            </select>
          ) : null}
          {locations.length > 0 ? (
            <select aria-label="Filtrar por local" className="h-10 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm" value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)}>
              <option value="todos">Todos os locais</option>
              {locations.filter((l) => l.is_active).map((l) => <option key={l.id} value={l.id}>{l.name}{l.is_telemedicine ? " (online)" : ""}</option>)}
              <option value="sem">Sem local</option>
            </select>
          ) : null}
          <IntegrationsMenu clinicId={clinicId} professionalId={defaultProfessionalId} />
          <Button size="sm" className="min-h-10" onClick={openCreate} disabled={!clinicId}>
            <CalendarPlus className="h-4 w-4" />
            Novo compromisso
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col">
        {/* Atualizando a faixa visível (navegação/troca de view) — eventos anteriores seguem na tela
            (keepPreviousData); este é o feedback de carregamento da nova janela. */}
        {isFetching && !isError ? (
          <p className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            Atualizando agenda…
          </p>
        ) : null}
        {/* Falha do Google é sinalizada sem derrubar a agenda interna (S10). */}
        {!isFetching && !isError && googleError ? (
          <p className="mb-2 text-xs text-muted-foreground" role="status">
            Mostrando a agenda interna. Não foi possível carregar os eventos do Google agora.
          </p>
        ) : null}
        {/* Remarcar (arrastar/redimensionar) falhou: o evento volta à posição e avisamos o motivo. */}
        {update.isError ? (
          <p className="mb-2 text-sm text-destructive" role="alert">
            Não foi possível remarcar o compromisso. Tente novamente.
          </p>
        ) : null}
        {isError ? (
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">Não foi possível carregar a agenda.</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : null}

        {extras.isError ? (
          <p className="mb-2 text-sm text-destructive" role="alert">Não foi possível carregar bloqueios e lembretes.</p>
        ) : null}
        {clinicView ? (
          <ClinicDayGrid
            day={day}
            onDay={setDay}
            items={items}
            professionals={columnsPros}
            emptyText={profFilter === "sem" ? "Nada sem profissional neste dia." : undefined}
            selfId={defaultProfessionalId}
            classesOf={(it) => agendaItemClasses(it, teleIds)}
            onSelect={(it) => (it.appointment ? onSelectInternal(it.appointment) : it.source === "google" ? setGoogleView(it) : setExtraOpen(it))}
            onCreateAt={(start, professionalId) => onCreateAt(start, false, professionalId)}
          />
        ) : (
          <Suspense fallback={<Skeleton className="h-[720px] w-full" />}>
            <AgendaCalendar
              items={items}
              onRangeChange={onRangeChange}
              onSelectInternal={onSelectInternal}
              onSelectGoogle={onSelectGoogle}
              onSelectExtra={setExtraOpen}
              onCreateAt={onCreateAt}
              onMoveInternal={onMoveInternal}
              unitNames={unitNames}
              teleIds={teleIds}
            />
          </Suspense>
        )}

        <div role="group" aria-label="Formatos" className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {([["vtx-kind-office fc-evt-consulta", "Presencial"], ["vtx-kind-tele fc-evt-consulta", "Telemedicina"], ["vtx-kind-block", "Bloqueio"], ["vtx-kind-reminder", "Lembrete"]] as const).map(([cls, label]) => (
            <span key={label} className="vtx-cal inline-flex items-center gap-1.5"><span className={`vtx-day-evt inline-block h-4 w-6 ${cls}`} aria-hidden />{label}</span>
          ))}
        </div>

        {/* Duas legendas (como o Nutrio): cores por TIPO de evento e por STATUS do agendamento. */}
        <div className="mt-3 flex flex-col gap-2 border-t pt-3 text-xs sm:flex-row sm:flex-wrap sm:items-start sm:gap-x-8">
          <Legend title="Tipos de evento" items={typeLegend} />
          <Legend title="Situação da consulta" items={statusLegend} />
          <p className="text-muted-foreground"><span className="font-medium">Marcas:</span> “Pelo paciente” = o paciente marcou no app · “A pedido” = a Recepção marcou a pedido do paciente · “Agendado pela página” = a pessoa marcou pelo link público da clínica · “✓ Paciente confirmou” = presença confirmada no app · “Teleconsulta” = a consulta tem sala de vídeo.</p>
        </div>
      </CardContent>

      {clinicId ? (
        <AppointmentDialog
          open={dialogOpen && entryTab === "consulta"}
          onOpenChange={setDialogOpen}
          clinicId={clinicId}
          existing={editing}
          defaultProfessionalId={createProf ?? (profFilter !== "todos" && profFilter !== "sem" ? profFilter : defaultProfessionalId)}
          initialStart={createStart}
          defaultUnitId={unitFilter !== "todos" && unitFilter !== "sem" ? unitFilter : null}
          onSlotFreed={(appt, entries) => { setDialogOpen(false); setFreed({ appt, entries }); }}
          prefill={dialogPrefill}
          tabs={<EntryTabs value={entryTab} onChange={setEntryTab} />}
        />
      ) : null}
      {clinicId && dialogOpen && entryTab === "bloqueio" ? (
        <BlockDialog clinicId={clinicId} existing={null} initialStart={createStart} wholeClinic={wholeClinic} tabs={<EntryTabs value={entryTab} onChange={setEntryTab} />}
          defaultProfessionalId={createProf ?? (profFilter !== "todos" && profFilter !== "sem" ? profFilter : defaultProfessionalId)} onClose={() => setDialogOpen(false)} />
      ) : null}
      {clinicId && dialogOpen && entryTab === "lembrete" ? (
        <ReminderDialog clinicId={clinicId} existing={null} initialStart={createStart} defaultProfessionalId={createProf} tabs={<EntryTabs value={entryTab} onChange={setEntryTab} />} onClose={() => setDialogOpen(false)} />
      ) : null}
      {clinicId && extraOpen?.block ? <BlockDialog clinicId={clinicId} existing={extraOpen.block} wholeClinic={wholeClinic} defaultProfessionalId={null} onClose={() => setExtraOpen(null)} /> : null}
      {clinicId && extraOpen?.reminder ? <ReminderDialog clinicId={clinicId} existing={extraOpen.reminder} onClose={() => setExtraOpen(null)} /> : null}
      {clinicId ? <WaitlistFreedDialog clinicId={clinicId} freed={freed?.appt ?? null} entries={freed?.entries ?? []} defaultProfessionalId={defaultProfessionalId} onClose={() => setFreed(null)} /> : null}

      {/* Leitura de evento do Google (read-only — sem editar/excluir). */}
      <Dialog open={Boolean(googleView)} onOpenChange={(o) => !o && setGoogleView(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="truncate">{googleView?.title}</span>
              <Badge tone="muted" className="shrink-0">
                Google
              </Badge>
            </DialogTitle>
            <DialogDescription>Evento do Google Agenda — somente leitura.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <p className="text-sm text-foreground">{googleView ? googleEventWhen(googleView) : null}</p>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
