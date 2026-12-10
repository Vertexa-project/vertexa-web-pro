import { useMemo } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin from "@fullcalendar/interaction";
import ptBrLocale from "@fullcalendar/core/locales/pt-br";
import type { EventInput } from "@fullcalendar/core";

import { GOOGLE_META, isCanceledSituation, SITUATION_META, situationOf, TYPE_META } from "@/lib/domain/agenda";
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
  const isGoogle = item.source === "google";
  const classNames: string[] = [];
  if (isGoogle) {
    classNames.push(GOOGLE_META.className);
  } else {
    if (item.appointmentType) classNames.push(TYPE_META[item.appointmentType].className); // cor (preenchimento) = TIPO
    if (item.appointment) classNames.push("fc-evt-sit", SITUATION_META[situationOf(item.appointment)].className); // barra esquerda = SITUAÇÃO
  }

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
    editable: !isGoogle,
    startEditable: !isGoogle,
    durationEditable: !isGoogle,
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
        // Janela clínica: 06:00–23:00 (sem madrugada), rótulo por hora + linhas de 30min (limpo).
        slotMinTime="06:00:00"
        slotMaxTime="23:00:00"
        slotDuration="00:30:00"
        slotLabelInterval="01:00:00"
        scrollTime="07:00:00"
        // Expediente seg–sáb 08:00–19:00; fora dele sombreia sutilmente (não bloqueia criar).
        businessHours={{ daysOfWeek: [1, 2, 3, 4, 5, 6], startTime: "08:00", endTime: "19:00" }}
        eventOverlap
        editable
        events={events}
        // A agenda interna não tem compromisso de dia inteiro → impede arrastar p/ a faixa all-day
        // (evitaria gravar starts_at à meia-noite sem efeito visual). Google não é arrastável.
        eventAllow={(dropInfo) => !dropInfo.allDay}
        eventDidMount={(arg) => {
          // Agenda online (E7): a marca vai em TEXTO (não só cor) — "Pelo paciente", "A pedido", "✓ Paciente confirmou".
          const tags: string[] = [];
          // Situação e local em TEXTO (não só cor): só as que fogem do normal, para não poluir.
          const sit = arg.event.extendedProps.situation as keyof typeof SITUATION_META | undefined;
          if (sit && (sit === "em_consulta" || sit === "realizada" || sit === "faltou" || isCanceledSituation(sit))) tags.push(SITUATION_META[sit].label);
          const tele = Boolean(arg.event.extendedProps.tele);
          // Teleconsulta (sala de vídeo criada) em TEXTO; no local online ela já diz tudo, então não repete "(online)".
          if (tele) tags.push("Teleconsulta");
          if (arg.event.extendedProps.place && !(tele && String(arg.event.extendedProps.place).endsWith("(online)"))) tags.push(String(arg.event.extendedProps.place));
          if (arg.event.extendedProps.origin === "paciente") tags.push("Pelo paciente");
          if (arg.event.extendedProps.origin === "pedido") tags.push("A pedido");
          if (arg.event.extendedProps.origin === "pagina_publica") tags.push("Agendado pela página");
          if (arg.event.extendedProps.patientConfirmed) tags.push("✓ Paciente confirmou");
          if (tags.length > 0) {
            const target = arg.el.querySelector(".fc-event-title, .fc-list-event-title");
            if (target) { const tag = document.createElement("span"); tag.className = "vtx-evt-tag"; tag.textContent = ` · ${tags.join(" · ")}`; target.appendChild(tag); }
            const label = `${arg.event.title}. ${tags.map((t) => (t === "Pelo paciente" ? "Marcada pelo paciente" : t === "A pedido" ? "Marcada a pedido do paciente" : t === "Agendado pela página" ? "Agendada pela página pública" : t === "✓ Paciente confirmou" ? "Confirmada pelo paciente" : t)).join(". ")}`;
            arg.el.setAttribute("aria-label", label);
            arg.el.setAttribute("title", label);
          }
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
