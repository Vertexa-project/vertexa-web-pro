// Agenda de aplicações (próximas) e histórico. Prevista, realizada, atrasada, cancelada e reagendada; relato do paciente fica separado até a equipe validar.
import { useMemo, useState } from "react";
import { FlaskConical, Syringe } from "lucide-react";

import { ConfirmApplicationDialog } from "./ConfirmApplicationDialog";
import { RescheduleDialog } from "./RescheduleDialog";
import { ReasonDialog, StateBadge } from "./medUi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useMedMutations, usePendingExams } from "@/hooks/useMedication";
import { AUDIT_LABEL as AUDIT, dateBR, formatDose, lateText, PLACE_LABEL, sortHistory, treatmentError, type MedApp, type MedOverview } from "@/lib/domain/treatment";

type Dlg = { kind: "confirm" | "reschedule" | "cancel" | "dismiss" | "exam"; app: MedApp } | null;

function ExamLinker({ app, patientId, onDone }: { app: MedApp; patientId: string; onDone: () => void }) {
  const exams = usePendingExams(patientId, true);
  const m = useMedMutations(patientId);
  const [err, setErr] = useState<string | null>(null);
  const linked = new Set(app.exams.map((e) => e.id));
  const free = (exams.data ?? []).filter((e) => !linked.has(e.id));
  return (
    <div className="min-w-0 space-y-2 rounded-md border p-2 text-sm">
      <p className="text-xs text-muted-foreground">Exame pendente ligado à aplicação é só um aviso: não bloqueia nem libera a dose.</p>
      {app.exams.map((e) => (
        <div key={e.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words">{e.name} · {e.status === "pending" ? "pendente" : e.status === "received" ? "recebido" : "dispensado"}</span>
          <Button size="sm" variant="ghost" onClick={() => m.unlinkExam.mutateAsync({ appId: app.id, examItemId: e.id }).catch((x) => setErr(treatmentError(x)))}>Tirar</Button></div>
      ))}
      {free.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum outro exame pendente deste paciente.</p> : free.map((e) => (
        <div key={e.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words">{e.name}</span>
          <Button size="sm" variant="outline" onClick={() => m.linkExam.mutateAsync({ appId: app.id, examItemId: e.id }).catch((x) => setErr(treatmentError(x)))}>Ligar</Button></div>
      ))}
      {err ? <p className="text-destructive" role="alert">{err}</p> : null}
      <Button size="sm" variant="ghost" onClick={onDone}>Fechar</Button>
    </div>
  );
}

function AppRow({ app, d, patientId, onOpen, exam, setExam }: { app: MedApp; d: MedOverview; patientId: string; onOpen: (k: NonNullable<Dlg>["kind"]) => void; exam: boolean; setExam: (b: boolean) => void }) {
  const reported = app.report?.status === "pending";
  return (
    <li className="min-w-0 space-y-2 rounded-md border p-3" data-testid="aplicacao">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Syringe className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <p className="min-w-0 break-words text-sm font-semibold">{app.item_name} · {dateBR(app.scheduled_on)}</p>
        <StateBadge state={app.state} days={app.days_late} />
        <Badge tone="outline">{PLACE_LABEL[app.place]}</Badge>
      </div>
      {app.state === "late" ? <p className="text-xs text-destructive">{lateText(app.days_late)}</p> : null}
      {reported ? <p className="break-words rounded-md bg-info/10 p-2 text-sm">O paciente informou que aplicou em {dateBR(app.report?.on)}. Isso é um relato: só conta como realizada quando você confirmar.</p> : null}
      {app.report?.status === "dismissed" ? <p className="text-xs text-muted-foreground">O relato do paciente foi recusado pela equipe.</p> : null}
      {app.pending_exams > 0 ? <p className="flex items-start gap-1 text-sm text-warning-foreground"><FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{app.pending_exams === 1 ? "1 exame pendente" : `${app.pending_exams} exames pendentes`} ligado(s) a esta aplicação (só aviso).</p> : null}
      {app.reminder_patient?.status === "failed" ? <p className="break-words text-xs text-destructive">O aviso ao paciente falhou: {app.reminder_patient.error ?? "erro no envio"} ({app.reminder_patient.attempts} {app.reminder_patient.attempts === 1 ? "tentativa" : "tentativas"}).</p> : null}
      {app.reminder_patient?.status === "sent" ? <p className="text-xs text-muted-foreground">Aviso enviado ao paciente pelo app.</p> : null}
      {d.can_apply ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => onOpen("confirm")}>Confirmar aplicação</Button>
          <Button size="sm" variant="outline" onClick={() => onOpen("reschedule")}>Reagendar</Button>
          <Button size="sm" variant="outline" onClick={() => onOpen("cancel")}>Cancelar</Button>
          <Button size="sm" variant="ghost" onClick={() => setExam(!exam)}>Exames</Button>
          {reported ? <Button size="sm" variant="ghost" onClick={() => onOpen("dismiss")}>Recusar relato</Button> : null}
        </div>
      ) : null}
      {exam ? <ExamLinker app={app} patientId={patientId} onDone={() => setExam(false)} /> : null}
    </li>
  );
}

export function ApplicationsSection({ d, patientId }: { d: MedOverview; patientId: string }) {
  const m = useMedMutations(patientId);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [examOpen, setExamOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = () => { setDlg(null); setError(null); };
  const prescribed = (app: MedApp) => d.items.find((i) => i.id === app.item_id)?.current ?? null;
  const following = (app: MedApp) => d.next.filter((x) => x.item_id === app.item_id && x.scheduled_on > app.scheduled_on).length;

  return (
    <Card>
      <CardHeader className="space-y-0"><CardTitle className="flex items-center gap-2 text-base"><Syringe className="h-4 w-4 text-muted-foreground" aria-hidden />Próximas aplicações</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {d.next.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma aplicação prevista. Crie uma agenda no medicamento (por data ou intervalo).</p> : (
          <ul className="space-y-3">
            {d.next.slice(0, 12).map((a) => <AppRow key={a.id} app={a} d={d} patientId={patientId} onOpen={(k) => setDlg({ kind: k, app: a })} exam={examOpen === a.id} setExam={(b) => setExamOpen(b ? a.id : null)} />)}
          </ul>
        )}
        {d.next.length > 12 ? <p className="text-xs text-muted-foreground">Mostrando as 12 primeiras de {d.next.length} previstas.</p> : null}
        {dlg?.kind === "confirm" ? <ConfirmApplicationDialog app={dlg.app} patientId={patientId} prescribed={prescribed(dlg.app)} onClose={close} /> : null}
        {dlg?.kind === "reschedule" ? <RescheduleDialog app={dlg.app} patientId={patientId} followingCount={following(dlg.app)} onClose={close} /> : null}
        <ReasonDialog open={dlg?.kind === "cancel"} onClose={close} busy={m.cancel.isPending} error={error} title="Cancelar esta aplicação" saveLabel="Cancelar aplicação" label="Motivo"
          description="Ela fica no histórico como cancelada e o aviso dela também é cancelado." onSubmit={(reason) => m.cancel.mutateAsync({ appId: (dlg as NonNullable<Dlg>).app.id, reason }).then(close).catch((e) => setError(treatmentError(e)))} />
        <ReasonDialog open={dlg?.kind === "dismiss"} onClose={close} busy={m.dismiss.isPending} error={error} required={false} title="Recusar o relato do paciente" saveLabel="Recusar relato" label="Observação (opcional)"
          description="A aplicação continua prevista. O relato fica no histórico como recusado." onSubmit={(note) => m.dismiss.mutateAsync({ appId: (dlg as NonNullable<Dlg>).app.id, note }).then(close).catch((e) => setError(treatmentError(e)))} />
      </CardContent>
    </Card>
  );
}

export function HistorySection({ d }: { d: MedOverview }) {
  const [all, setAll] = useState(false);
  const history = useMemo(() => sortHistory(d.history), [d.history]);
  const rows = all ? history : history.slice(0, 6);
  return (
    <Card>
      <CardHeader className="space-y-0"><CardTitle className="text-base">Histórico das aplicações</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        {d.history.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há aplicações realizadas, canceladas ou reagendadas.</p> : (
          <ul className="divide-y">
            {rows.map((a) => (
              <li key={a.id} className="min-w-0 space-y-1 py-2 text-sm" data-testid="historico">
                <div className="flex min-w-0 flex-wrap items-center gap-2"><span className="min-w-0 break-words font-medium">{a.item_name} · {dateBR(a.status === "done" ? a.done_on : a.scheduled_on)}</span><StateBadge state={a.state} /></div>
                {a.status === "done" ? <p className="break-words text-muted-foreground">{formatDose(a.dose, a.unit)} · {PLACE_LABEL[a.place]}{a.performed_by ? ` · aplicada por ${a.performed_by}` : ""}{a.stock ? ` · baixa do lote ${a.stock.lot}` : ""}{a.report?.status === "validated" ? " · o paciente tinha informado" : ""}</p> : null}
                {a.status === "cancelled" ? <p className="break-words text-muted-foreground">Motivo: {a.cancel_reason}</p> : null}
                {a.status === "rescheduled" && a.moved_to ? <p className="text-muted-foreground">Passou para {dateBR(a.moved_to.scheduled_on)}</p> : null}
              </li>
            ))}
          </ul>
        )}
        {history.length > 6 ? <button type="button" className="min-h-10 text-xs underline text-primary-ink" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : `Ver todas (${history.length})`}</button> : null}
        <details className="text-sm">
          <summary className="min-h-10 cursor-pointer py-2 text-muted-foreground">Quem fez o quê (auditoria)</summary>
          <ul className="space-y-1">
            {d.audit.map((r, i) => <li key={i} className="min-w-0 break-words text-xs text-muted-foreground">{dateBR(r.at)} · {AUDIT[r.action] ?? r.action}{r.actor ? ` · ${r.actor}` : ""}</li>)}
          </ul>
        </details>
      </CardContent>
    </Card>
  );
}
