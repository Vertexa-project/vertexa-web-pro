import { useMemo } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin from "@fullcalendar/interaction";
import ptBrLocale from "@fullcalendar/core/locales/pt-br";
import type { EventInput } from "@fullcalendar/core";

import { situationOf } from "@/lib/domain/agenda";
import { agendaItemClasses } from "./agendaEventClasses";
import { decorateAgendaEvent, type AgendaEventProps } from "./agendaEventTags";
import type { AgendaItem, AppointmentView } from "@/types/db";

/**
 * Calendário da agenda (Sessão 12) — FullCalendar v6, carregado via lazy() pelo AgendaCard
 * (chunk próprio, fora do caminho crítico do Dashboard). Mês/Semana/Dia/Lista, pt-BR, timeZone
 * local (demo BR). Eventos internos (S6) são editáveis (clique = editar; arrastar/redimensionar =
 * remarcar); eventos do Google (S10) são READ-ONLY (sem editar/excluir/drag) e abrem só leitura.
 * A janela visível dispara onRangeChange (datesSet) → a busca é RANGE-DRIVEN.
 */
interface AgendaCalendarProps {
  items: AgendaItem[];
  onRangeChange: (fromISO: string, toISO: string) => void;
  onSelectInternal: (appt: AppointmentView) => void;
  onSelectGoogle: (item: AgendaItem) => void;
  /** Bloqueio ou lembrete clicado. */
  onSelectExtra?: (item: AgendaItem) => void;
  onCreateAt: (start: Date, allDay: boolean) => void;
  /** Remarcar (drag/resize) — resolve a Promise da mutação; rejeição reverte o movimento. */
  onMoveInternal: (appt: AppointmentView, startISO: string, endISO: string | null) => Promise<unknown>;
  /** Nome do local por id (aparece no texto do compromisso). */
  unitNames?: Record<string, string>;
  /** Consultas que têm sala de teleconsulta (marca "Teleconsulta" em texto). */
  teleIds?: ReadonlySet<string>;
}

const EMPTY_TELE: ReadonlySet<string> = new Set();

function toEvent(item: AgendaItem, unitNames: Record<string, string>, teleIds: ReadonlySet<string>): EventInput {
  const internal = item.source === "internal"; // só consulta arrasta e redimensiona
  const classNames = agendaItemClasses(item, teleIds);
  // All-day do Google: usar a DATA pura (YYYY-MM-DD) sem hora/fuso evita o off-by-one (UTC↔BR).
  const start = item.all_day ? item.starts_at.slice(0, 10) : item.starts_at;
  const end = item.all_day
    ? item.ends_at
      ? item.ends_at.slice(0, 10)
      : undefined
    : (item.ends_at ?? undefined);

  return {
    id: item.id,
    title: item.title,
    start,
    end,
    allDay: item.all_day,
    editable: internal,
    startEditable: internal,
    durationEditable: internal,
    classNames,
    extendedProps: {
      source: item.source,
      appointmentType: item.appointmentType,
      appointmentStatus: item.appointmentStatus,
      googleEventStatus: item.googleEventStatus,
      origin: item.appointment?.origin,
      situation: item.appointment ? situationOf(item.appointment) : undefined,
      place: item.appointment?.unit_id ? unitNames[item.appointment.unit_id] : undefined,
      patientConfirmed: Boolean(item.appointment?.patient_confirmed_at),
      tele: Boolean(item.appointment && teleIds.has(item.appointment.id)),
    },
  };
}

export default function AgendaCalendar({
  items,
  onRangeChange,
  onSelectInternal,
  onSelectGoogle,
  onSelectExtra,
  onCreateAt,
  onMoveInternal,
  unitNames = {},
  teleIds = EMPTY_TELE,
}: AgendaCalendarProps) {
  const events = useMemo(() => items.map((i) => toEvent(i, unitNames, teleIds)), [items, unitNames, teleIds]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  return (
    <div className="vtx-cal h-[720px]">
      <FullCalendar
        plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
        initialView="timeGridWeek"
        locale={ptBrLocale}
        timeZone="local"
        height="100%"
        headerToolbar={{
          left: "prev,next today",
          center: "title",
          right: "dayGridMonth,timeGridWeek,timeGridDay,listWeek",
        }}
        buttonText={{ today: "Hoje", month: "Mês", week: "Semana", day: "Dia", list: "Lista" }}
        allDaySlot
        allDayText="Dia todo"
        nowIndicator
        expandRows
        dayMaxEvents={3}
        // "+N" curto cabe na célula do Mês no celular ("mais +N" passava de 39 px em 390).
        moreLinkContent={(arg) => arg.shortText}
        // Janela clínica: 06:00–23:00 (sem madrugada), rótulo por hora + linhas de 30min (limpo).
        slotMinTime="06:00:00"
        slotMaxTime="23:00:00"
        slotDuration="00:30:00"
        slotLabelInterval="01:00:00"
        scrollTime="07:00:00"
        // Expediente seg–sáb 08:00–19:00; fora dele sombreia sutilmente (não bloqueia criar).
        businessHours={{ daysOfWeek: [1, 2, 3, 4, 5, 6], startTime: "08:00", endTime: "19:00" }}
        eventOverlap
        // no Mês também em bloco, para os quatro formatos (cheio, borda, listrado, tracejado) aparecerem
        eventDisplay="block"
        editable
        events={events}
        // A agenda interna não tem compromisso de dia inteiro → impede arrastar p/ a faixa all-day
        // (evitaria gravar starts_at à meia-noite sem efeito visual). Google não é arrastável.
        eventAllow={(dropInfo) => !dropInfo.allDay}
        eventDidMount={(arg) => {
          // Marcas em TEXTO (situação, local, origem, confirmação); teleconsulta: texto em Semana/Dia/Lista e ícone com title na visão Mês (bloco estreito).
          decorateAgendaEvent(arg.el, arg.event.title, arg.event.extendedProps as AgendaEventProps, arg.view.type);
          // Distinção do Google não pode depender só da cor (a11y): rótulo + tooltip "somente leitura".
          if (arg.event.extendedProps.source === "google") {
            const label = `Google, somente leitura: ${arg.event.title}`;
            arg.el.setAttribute("aria-label", label);
            arg.el.setAttribute("title", label);
          }
        }}
        datesSet={(arg) => onRangeChange(arg.start.toISOString(), arg.end.toISOString())}
        eventClick={(arg) => {
          const item = byId.get(arg.event.id);
          if (!item) return;
          if (item.source === "internal" && item.appointment) onSelectInternal(item.appointment);
          else if (item.source === "google") onSelectGoogle(item);
          else onSelectExtra?.(item);
        }}
        dateClick={(arg) => onCreateAt(arg.date, arg.allDay)}
        eventDrop={(arg) => {
          const item = byId.get(arg.event.id);
          if (!item || item.source !== "internal" || !item.appointment) {
            arg.revert();
            return;
          }
          const startISO = arg.event.start ? arg.event.start.toISOString() : item.appointment.starts_at;
          const endISO = arg.event.end ? arg.event.end.toISOString() : null;
          void onMoveInternal(item.appointment, startISO, endISO).catch(() => arg.revert());
        }}
        eventResize={(arg) => {
          const item = byId.get(arg.event.id);
          if (!item || item.source !== "internal" || !item.appointment) {
            arg.revert();
            return;
          }
          const startISO = arg.event.start ? arg.event.start.toISOString() : item.appointment.starts_at;
          const endISO = arg.event.end ? arg.event.end.toISOString() : null;
          void onMoveInternal(item.appointment, startISO, endISO).catch(() => arg.revert());
        }}
      />
    </div>
  );
}
