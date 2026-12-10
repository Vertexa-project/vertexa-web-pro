import { Badge } from "@/components/ui/badge";
import { SITUATION_META } from "@/lib/domain/agenda";
import type { AppointmentSituation } from "@/types/db";

/** Situação da consulta em texto e cor (a cor nunca é o único sinal). */
export function SituationBadge({ situation, className }: { situation: AppointmentSituation; className?: string }) {
  const m = SITUATION_META[situation];
  return <Badge tone={m.tone} className={className} data-testid="situacao">{m.label}</Badge>;
}
