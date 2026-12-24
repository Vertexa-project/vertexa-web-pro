// Datas do plano: cada uma vira lembrete da equipe e aviso no app do paciente quando o plano é aprovado.
import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { CareKind } from "@/lib/domain/careSchedule";
import { isoDateBRText } from "@/lib/domain/patientReminders";
import { MARCO_KINDS, MARCO_TITLE, MAX_MILESTONES, milestoneDueIso, milestoneOn, type ReportMilestone } from "@/lib/domain/returnReport";

export function MilestonesEditor({ milestones, today, onChange }: { milestones: ReportMilestone[]; today: string; onChange: (ms: ReportMilestone[]) => void }) {
  const patch = (i: number, m: ReportMilestone) => onChange(milestones.map((x, k) => (k === i ? m : x)));
  return (
    <fieldset className="min-w-0 space-y-3 rounded-md border p-3">
      <legend className="px-1 text-sm font-semibold">Datas que viram lembrete</legend>
      {milestones.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma data. O plano sai sem lembretes.</p> : null}
      {milestones.map((m, i) => (
        <div key={i} className="space-y-1">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Label htmlFor={`plano-marco-${i}`} className="text-xs text-muted-foreground">O que</Label>
              <Select value={m.kind} onValueChange={(v) => patch(i, { ...m, kind: v as CareKind })}>
                <SelectTrigger id={`plano-marco-${i}`} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{MARCO_KINDS.map((k) => <SelectItem key={k} value={k}>{MARCO_TITLE[k]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Button type="button" size="icon" variant="ghost" aria-label={`Remover a data de ${MARCO_TITLE[m.kind]}`} onClick={() => onChange(milestones.filter((_, k) => k !== i))}>
              <Trash2 className="h-4 w-4" aria-hidden />
            </Button>
          </div>
          {m.dueOn ? (
            <p className="text-xs text-muted-foreground">{isoDateBRText(m.dueOn)}, prazo do fechamento da consulta.</p>
          ) : (
            <Input
              type="date" min={today} aria-label={`Data de ${MARCO_TITLE[m.kind]}`}
              value={m.on ?? (Number.isInteger(m.weeks) && m.weeks > 0 ? milestoneDueIso(today, m.weeks) : "")}
              onChange={(e) => e.target.value && patch(i, milestoneOn(m, e.target.value, today))}
            />
          )}
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" disabled={milestones.length >= MAX_MILESTONES} onClick={() => onChange([...milestones, { kind: "contact", weeks: 2 }])}>
        <Plus className="h-4 w-4" aria-hidden /> Adicionar data
      </Button>
    </fieldset>
  );
}
