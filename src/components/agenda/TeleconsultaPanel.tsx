import { useEffect, useState } from "react";
import { Check, Copy, Loader2, Video } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSituationMutation, useTeleRoom, useTeleRoomCreate } from "@/hooks/useAgendaE2";
import { agendaErrorText, whenBR } from "@/lib/domain/agendaOnline";
import { isTeleUrl, offerInProgress, teleAllowed, teleCanCreate } from "@/lib/domain/teleconsulta";
import { situationOf } from "@/lib/domain/agenda";
import type { AppointmentSituation, AppointmentView } from "@/types/db";

/**
 * Teleconsulta da consulta: entrar na sala de vídeo (nova aba), copiar o link para mandar ao paciente e, ao entrar com a consulta ainda
 * agendada/confirmada, oferecer marcar "Em consulta". O paciente vê o link no app só de 30 min antes até o fim da consulta.
 */
export function TeleconsultaPanel({ appointment, clinicId, online, onSituation }: { appointment: AppointmentView; clinicId: string; online: boolean; onSituation?: (s: AppointmentSituation) => void }) {
  const situation = situationOf(appointment);
  const allowed = teleAllowed(situation);
  const canCreate = teleCanCreate(situation);
  const room = useTeleRoom(appointment.id, allowed);
  const create = useTeleRoomCreate(clinicId, appointment.id);
  const mark = useSituationMutation(clinicId);
  const [copied, setCopied] = useState(false);
  const [asked, setAsked] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  useEffect(() => { setCopied(false); setAsked(false); setMsg(null); }, [appointment.id]);

  const data = room.data ?? create.data ?? null;
  const url = data && isTeleUrl(data.url) ? data.url : null;

  if (!allowed) return online ? <p className="text-sm text-muted-foreground" data-testid="tele-cancelada">Consulta cancelada: sem sala de teleconsulta.</p> : null;
  if (room.isLoading) return <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />Carregando teleconsulta…</p>;
  if (!url && !canCreate) return online ? <p className="text-sm text-muted-foreground" data-testid="tele-encerrada">Consulta já encerrada: sem sala de teleconsulta.</p> : null;
  if (!url && !online) {
    return (
      <section className="min-w-0 space-y-2 rounded-lg border border-dashed p-3" aria-label="Teleconsulta" data-testid="painel-tele">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium text-foreground">Teleconsulta</span>
          <Button type="button" size="sm" variant="outline" onClick={() => { setMsg(null); create.mutate(undefined, { onError: (e) => setMsg({ kind: "error", text: agendaErrorText(e) }) }); }} disabled={create.isPending}>
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Video className="h-4 w-4" aria-hidden />}Gerar sala de vídeo
          </Button>
        </div>
        {msg ? <p role="alert" className="text-sm text-destructive">{msg.text}</p> : null}
      </section>
    );
  }

  function enter() {
    if (!url) return;
    window.open(url, "_blank", "noopener,noreferrer");
    if (offerInProgress(situation)) setAsked(true);
  }
  async function copy() {
    if (!url) return;
    try { await navigator.clipboard.writeText(url); setCopied(true); setMsg(null); window.setTimeout(() => setCopied(false), 3000); }
    catch { setMsg({ kind: "error", text: "Não consegui copiar. Selecione o link abaixo e copie." }); }
  }
  function startNow() {
    mark.mutate({ id: appointment.id, situation: "em_consulta" }, {
      onSuccess: () => { setAsked(false); setMsg({ kind: "ok", text: "Consulta marcada como Em consulta." }); onSituation?.("em_consulta"); },
      onError: (e) => setMsg({ kind: "error", text: agendaErrorText(e) }),
    });
  }

  return (
    <section className="min-w-0 space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-3" aria-label="Teleconsulta" data-testid="painel-tele">
      <div className="flex flex-wrap items-center gap-2">
        <Video className="h-4 w-4 text-primary" aria-hidden />
        <span className="text-sm font-medium text-foreground">Teleconsulta</span>
        {data ? <span className="min-w-0 break-words text-xs text-muted-foreground">O paciente vê o link no app a partir de {whenBR(data.opens_at)}.</span> : null}
      </div>
      {url ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={enter}><Video className="h-4 w-4" aria-hidden />Entrar na teleconsulta</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void copy()}>
              {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}{copied ? "Link copiado" : "Copiar link"}
            </Button>
          </div>
          <p className="min-w-0 break-all text-xs text-muted-foreground" data-testid="tele-url">{url}</p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Ainda não há sala para esta consulta online.</p>
      )}
      {!url ? (
        <Button type="button" size="sm" variant="outline" onClick={() => create.mutate(undefined, { onError: (e) => setMsg({ kind: "error", text: agendaErrorText(e) }) })} disabled={create.isPending}>
          {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Video className="h-4 w-4" aria-hidden />}Gerar sala de vídeo
        </Button>
      ) : null}
      {asked ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-background p-2 text-sm" role="group" aria-label="Marcar em consulta" data-testid="tele-oferta">
          <span className="min-w-0">Marcar esta consulta como “Em consulta”?</span>
          <Button type="button" size="sm" onClick={startNow} disabled={mark.isPending}>{mark.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}Marcar Em consulta</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsked(false)}>Agora não</Button>
        </div>
      ) : null}
      {msg ? <p role={msg.kind === "error" ? "alert" : "status"} className={msg.kind === "error" ? "text-sm text-destructive" : "text-sm text-foreground"}>{msg.text}</p> : null}
    </section>
  );
}
