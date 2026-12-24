// Detalhe do acompanhamento (Quadro #3428, C19): situação, ações e histórico de mensagens do paciente.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { SendReminderDialog } from "@/components/comms/SendReminderDialog";
import { ErrorState } from "@/components/feedback/ErrorState";
import { LoadingState } from "@/components/feedback/LoadingState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { followupAction, followupDetail, type FollowupRow } from "@/lib/api/followup";
import { CHANNEL_TEXT, dayBr, followupErrorText, situationInfo } from "@/lib/domain/followup";

function Fact({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words text-sm font-medium text-foreground">{value}</dd></div>;
}

export function FollowupDetail({ row, clinicId, onClose }: { row: FollowupRow; clinicId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ["followup", "detail", row.patient_id], queryFn: () => followupDetail(row.patient_id) });
  const [sending, setSending] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["followup"] });
  const act = useMutation({ mutationFn: (a: "pause" | "resume" | "close" | "reopen") => followupAction(row.patient_id, a), onSuccess: () => { setConfirmClose(false); refresh(); } });
  const p = detail.data?.patient;
  const info = situationInfo(p?.situation ?? row.situation);

  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent className="max-w-[calc(100vw-1rem)] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="break-words pr-6">{row.name}</DialogTitle>
          <DialogDescription><Badge tone={info.tone}>{info.label}</Badge></DialogDescription>
        </DialogHeader>
        <DialogBody className="min-w-0 space-y-5">
          {detail.isLoading ? <LoadingState /> : detail.isError || !p ? <ErrorState description={followupErrorText(detail.error)} onRetry={() => void detail.refetch()} /> : (
            <>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Fact label="Última consulta" value={dayBr(p.last_visit_on) || "Nunca"} />
                <Fact label="Data de retorno" value={dayBr(p.return_on) || "Sem data"} />
                <Fact label="Próximo horário" value={dayBr(p.next_appt_at) || "Nenhum marcado"} />
                <Fact label="Exames pedidos" value={p.exam_total ? `${p.exam_received} de ${p.exam_total} entregues` : "Nenhum em aberto"} />
                <Fact label="Canal" value={CHANNEL_TEXT[p.channel] ?? p.channel} />
                <Fact label="Régua" value={p.closed ? "Encerrado" : p.paused_reason === "dificuldade" ? "Pausada: pediu ajuda" : p.paused_reason ? "Pausada" : "Ativa"} />
              </dl>
              {p.imported_no_login ? <p className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">Cadastro importado sem acesso ao app: não recebe mensagem automática.</p> : null}
              <div className="grid gap-2 sm:grid-cols-2">
                <Button className="h-11" onClick={() => setSending(true)}>Enviar agora</Button>
                <Button asChild variant="outline" className="h-11"><Link to={`/agenda?agendar=${row.patient_id}`}>Agendar retorno</Link></Button>
                <Button variant="outline" className="h-11" disabled={act.isPending} onClick={() => act.mutate(p.paused_reason ? "resume" : "pause")}>{p.paused_reason ? "Retomar régua" : "Pausar régua"}</Button>
                {p.closed ? <Button variant="outline" className="h-11" disabled={act.isPending} onClick={() => act.mutate("reopen")}>Reabrir acompanhamento</Button>
                  : <Button variant="outline" className="h-11" disabled={act.isPending} onClick={() => (confirmClose ? act.mutate("close") : setConfirmClose(true))}>{confirmClose ? "Confirmar encerramento" : "Marcar como encerrado"}</Button>}
              </div>
              {act.isError ? <p role="alert" className="text-sm text-destructive">{followupErrorText(act.error)}</p> : null}
              <section aria-label="Histórico de mensagens" className="min-w-0 space-y-2">
                <h3 className="text-sm font-semibold text-foreground">Histórico de mensagens</h3>
                {detail.data?.history.length ? (
                  <ul className="divide-y">
                    {detail.data.history.map((h) => (
                      <li key={h.id} className="min-w-0 py-2 text-sm">
                        <p className="break-words font-medium">{h.subject}</p>
                        <p className="text-xs text-muted-foreground">{dayBr(h.at)} · {CHANNEL_TEXT[h.channel] ?? "WhatsApp"} · {h.status === "failed" ? "não saiu" : h.status === "pending" ? "na fila" : h.status === "simulated" ? "simulado" : "enviado"}</p>
                        {h.body ? <p className="whitespace-pre-wrap break-words text-muted-foreground">{h.body}</p> : null}
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">Nenhuma mensagem até agora.</p>}
              </section>
            </>
          )}
        </DialogBody>
        {sending ? <SendReminderDialog patientId={row.patient_id} patientName={row.name} clinicId={clinicId} source="manual" onClose={() => { setSending(false); refresh(); }} /> : null}
      </DialogContent>
    </Dialog>
  );
}
