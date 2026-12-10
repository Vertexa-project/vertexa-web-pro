import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { SituationBadge } from "@/components/agenda/SituationBadge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useSituationHistory, useSituationMutation } from "@/hooks/useAgendaE2";
import { SITUATION_META, situationOf, situationOptions } from "@/lib/domain/agenda";
import { agendaErrorText, whenBR } from "@/lib/domain/agendaOnline";
import type { WaitlistEntry } from "@/lib/domain/agendaE2";
import type { AppointmentSituation, AppointmentView } from "@/types/db";

/**
 * Situação da consulta com os botões para mudar (agendada, confirmada, em consulta, realizada, faltou, canceladas) e o histórico de quem mudou e quando.
 * Cancelar ou marcar falta libera o horário: o servidor devolve quem está na lista de espera para aquele serviço e local.
 */
export function AppointmentSituationPanel({ appointment, clinicId, onFreed, onChanged }: { appointment: AppointmentView; clinicId: string; onFreed?: (entries: WaitlistEntry[]) => void; onChanged?: (s: AppointmentSituation) => void }) {
  const [current, setCurrent] = useState<AppointmentSituation>(situationOf(appointment));
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const mutation = useSituationMutation(clinicId);
  const history = useSituationHistory(appointment.id);
  useEffect(() => { setCurrent(situationOf(appointment)); setMsg(null); setNote(""); }, [appointment]);

  const log = history.data ?? [];
  const last = log.length > 0 ? log[log.length - 1] : null;
  const shown = showAll ? [...log].reverse() : [...log].reverse().slice(0, 3);

  function change(next: AppointmentSituation) {
    setMsg(null);
    mutation.mutate({ id: appointment.id, situation: next, note }, {
      onSuccess: (r) => {
        setCurrent(r.situation);
        onChanged?.(r.situation);
        setNote("");
        if (r.freed && r.waitlist.length > 0) {
          setMsg({ kind: "ok", text: `Horário liberado. ${r.waitlist.length === 1 ? "1 pessoa está" : `${r.waitlist.length} pessoas estão`} na lista de espera para esse serviço e local.` });
          onFreed?.(r.waitlist);
        } else if (r.freed) setMsg({ kind: "ok", text: "Horário liberado. Ninguém está na lista de espera para esse serviço e local." });
        else setMsg({ kind: "ok", text: `Situação: ${SITUATION_META[r.situation].label}.` });
      },
      onError: (e) => setMsg({ kind: "error", text: agendaErrorText(e) }),
    });
  }

  return (
    <section className="min-w-0 space-y-3 rounded-lg border p-3" aria-label="Situação da consulta" data-testid="painel-situacao">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-foreground">Situação</span>
        <SituationBadge situation={current} />
        {last ? <span className="min-w-0 break-words text-xs text-muted-foreground">{last.by_name ? `por ${last.by_name}` : "pelo sistema"} em {whenBR(last.at)}</span> : null}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Mudar a situação">
        {situationOptions(current, appointment.starts_at).map((s) => (
          <Button key={s} type="button" size="sm" variant="outline" onClick={() => change(s)} disabled={mutation.isPending}>
            {mutation.isPending && mutation.variables?.situation === s ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {SITUATION_META[s].action}
          </Button>
        ))}
      </div>
      <div className="space-y-1">
        <Label htmlFor="sit-note" className="text-xs text-muted-foreground">Observação da mudança (opcional, fica no histórico)</Label>
        <Textarea id="sit-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: confirmou por telefone" />
      </div>
      {msg ? <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-sm text-destructive" : "text-sm text-foreground"}>{msg.text}</p> : null}
      {log.length > 0 ? (
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Histórico</p>
          <ul className="space-y-1 text-xs text-muted-foreground" aria-label="Histórico da situação">
            {shown.map((h, i) => (
              <li key={`${h.at}-${i}`} className="min-w-0 break-words">
                {whenBR(h.at)} · {h.from ? `${SITUATION_META[h.from].label} → ` : ""}{SITUATION_META[h.to].label} · {h.by_name ?? "sistema"}{h.note ? ` · “${h.note}”` : ""}
              </li>
            ))}
          </ul>
          {log.length > 3 ? <button type="button" className="text-xs text-primary underline" onClick={() => setShowAll((v) => !v)}>{showAll ? "Ver menos" : `Ver tudo (${log.length})`}</button> : null}
        </div>
      ) : null}
    </section>
  );
}
