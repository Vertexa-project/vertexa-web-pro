import { useEffect, useMemo, useRef } from "react";
import { addDays, format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DAY_END, DAY_START, NO_PRO, clinicDayColumns, slotAt } from "@/lib/domain/clinicDay";
import { cn } from "@/lib/utils";
import type { AgendaItem } from "@/types/db";

const HOUR_PX = 80;
const HOURS = Array.from({ length: (DAY_END - DAY_START) / 60 }, (_, i) => DAY_START / 60 + i);

interface Props {
  day: Date;
  onDay: (d: Date) => void;
  items: AgendaItem[];
  professionals: { id: string; name: string }[];
  emptyText?: string;
  selfId: string | null;
  classesOf: (item: AgendaItem) => string[];
  onSelect: (item: AgendaItem) => void;
  onCreateAt: (start: Date, professionalId: string | null) => void;
}

/** "Clínica inteira" (Quadro #3428, C17): o dia com uma coluna por profissional. Grade própria; no celular rola de lado. */
export function ClinicDayGrid({ day, onDay, items, professionals, emptyText = "Nenhum profissional que atende nesta clínica.", selfId, classesOf, onSelect, onCreateAt }: Props) {
  const columns = useMemo(() => clinicDayColumns(items, professionals, day, selfId), [items, professionals, day, selfId]);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = HOUR_PX; }, []);
  const px = (min: number) => ((min - DAY_START) / 60) * HOUR_PX;

  return (
    <div className="vtx-cal min-w-0">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" className="min-h-10 min-w-10" aria-label="Dia anterior" onClick={() => onDay(addDays(day, -1))}><ChevronLeft className="h-4 w-4" aria-hidden /></Button>
        <Button type="button" variant="outline" size="sm" className="min-h-10 min-w-10" aria-label="Próximo dia" onClick={() => onDay(addDays(day, 1))}><ChevronRight className="h-4 w-4" aria-hidden /></Button>
        <Button type="button" variant="outline" size="sm" className="min-h-10" onClick={() => onDay(new Date())}>Hoje</Button>
        <input type="date" aria-label="Dia da agenda" className="h-10 rounded-md border border-input bg-background px-2 text-sm" value={format(day, "yyyy-MM-dd")} onChange={(e) => e.target.value && onDay(parseISO(e.target.value))} />
        <span className="inline-block text-sm font-medium first-letter:uppercase">{format(day, "EEEE, d 'de' MMMM", { locale: ptBR })}</span>
      </div>
      {columns.length === 0 ? <p className="text-sm text-muted-foreground">{emptyText}</p> : (
        <div ref={scroll} className="h-[720px] overflow-auto rounded-md border" data-testid="clinica-inteira">
          <div className="grid min-w-full w-max" style={{ gridTemplateColumns: `3.5rem repeat(${columns.length}, minmax(10rem, 1fr))` }}>
            <div className="sticky left-0 top-0 z-30 border-b border-r bg-card" />
            {columns.map((c) => (
              <div key={c.id} className="sticky top-0 z-20 min-w-0 border-b border-r bg-card p-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate px-1 text-sm font-medium" title={c.name}>{c.name}</span>
                  <Button type="button" variant="ghost" size="sm" className="min-h-10 min-w-10 shrink-0 px-0" aria-label={`Novo registro para ${c.name}`} onClick={() => onCreateAt(slotAt(day, px(9 * 60), HOUR_PX), c.id === NO_PRO ? null : c.id)}><Plus className="h-4 w-4" aria-hidden /></Button>
                </div>
                {c.allDay.map((item) => <button key={item.id} type="button" className={cn("vtx-day-evt mb-1 block min-h-10 w-full truncate", classesOf(item))} title={item.title} onClick={() => onSelect(item)}>{item.title}</button>)}
              </div>
            ))}
            <div className="sticky left-0 z-10 border-r bg-card" style={{ height: HOURS.length * HOUR_PX }}>
              {HOURS.map((h) => <div key={h} className="pr-1 text-right text-xs text-muted-foreground" style={{ height: HOUR_PX }}>{String(h).padStart(2, "0")}:00</div>)}
            </div>
            {columns.map((c) => (
              <div key={c.id} role="group" aria-label={`Agenda de ${c.name}`} className="relative cursor-pointer border-r"
                style={{ height: HOURS.length * HOUR_PX, backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${HOUR_PX - 1}px, hsl(var(--border)) ${HOUR_PX - 1}px ${HOUR_PX}px)` }}
                onClick={(e) => { if (e.target === e.currentTarget) onCreateAt(slotAt(day, e.clientY - e.currentTarget.getBoundingClientRect().top, HOUR_PX), c.id === NO_PRO ? null : c.id); }}>
                {c.events.map((ev) => (
                  <button key={ev.item.id} type="button" title={ev.item.title} onClick={() => onSelect(ev.item)}
                    className={cn("vtx-day-evt absolute overflow-hidden", classesOf(ev.item))}
                    style={{ top: px(ev.top), height: Math.max(20, px(ev.bottom) - px(ev.top) - 2), left: `${(ev.lane / ev.lanes) * 100}%`, width: `${100 / ev.lanes}%` }}>
                    <span className="block text-[11px] leading-tight">{format(parseISO(ev.item.starts_at), "HH:mm")}</span>
                    <span className="block break-words text-xs font-medium leading-tight">{ev.item.title}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
