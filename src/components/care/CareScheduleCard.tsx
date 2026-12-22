// Cronograma individual na ficha (Quadro #2114 · E7): linha do tempo D0…D60 com o estado de cada marco, pausa/retomada, alta e
// marco de exames ligado ao pedido. Recepção vê os marcos sem nenhum dado clínico (o servidor já devolve só isso).
import { useState } from "react";
import { CalendarRange, Check, Send, FlaskConical, Loader2, Pause, Play, SkipForward, Undo2 } from "lucide-react";

import { CareTemplateDialog } from "./CareTemplateDialog";
import { SendReminderDialog } from "@/components/comms/SendReminderDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useCareActions, useCareSchedule } from "@/hooks/useCareSchedule";
import { useIsClinicAdmin } from "@/hooks/useIsClinicAdmin";
import {
  KIND_LABEL, STATE_LABEL, dayLabel, dischargeMilestones, examMilestoneText, milestoneState, pausedDays, resumeMilestones,
  type Milestone, type MilestoneState,
} from "@/lib/domain/careSchedule";
import { isoDateBRText } from "@/lib/domain/patientReminders";

const TONE: Record<MilestoneState, "muted" | "success" | "warning" | "destructive" | "info"> = {
  cancelled: "muted", done: "success", skipped: "muted", frozen: "info", overdue: "destructive", today: "warning", upcoming: "muted",
};

type Dlg = null | { type: "pause" | "resume" | "discharge" | "template" } | { type: "date" | "exams" | "remind"; m: Milestone };

export function CareScheduleCard({ patientId, patientName, clinicId }: { patientId: string; patientName: string; clinicId: string | null }) {
  const { data, isLoading, isError, refetch } = useCareSchedule(patientId);
  const act = useCareActions(patientId);
  const { isClinicAdmin } = useIsClinicAdmin(clinicId);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [raw, setRaw] = useState("");

  const run = (fn: () => Promise<unknown>, after?: () => void) => {
    setError(null);
    setOk(null);
    fn().then(() => { after?.(); setDlg(null); }).catch(() => setError("Não foi possível concluir. Tente novamente."));
  };
  const sch = data?.schedule ?? null;
  const open = sch && sch.status !== "discharged";
  const clinical = data?.clinical ?? false;
  const today = data?.today ?? "";
  const busy = Object.values(act).some((m) => m.isPending);

  const ms = data?.milestones ?? [];
  const resumeDays = sch?.paused_on ? pausedDays(sch.paused_on, today) : 0;
  const shifted = sch?.paused_on ? resumeMilestones(ms, sch.paused_on, today).filter((m, i) => m.due_on !== ms[i].due_on) : [];
  const toCancel = dischargeMilestones(ms).filter((m, i) => m.status !== ms[i].status).length;

  const statusBadge = !sch ? null : sch.status === "paused"
    ? <Badge tone="info">Em pausa{sch.paused_on ? ` desde ${isoDateBRText(sch.paused_on)}` : ""}</Badge>
    : sch.status === "discharged" ? <Badge tone="muted">Alta{sch.discharged_on ? ` em ${isoDateBRText(sch.discharged_on)}` : ""}</Badge>
      : <Badge tone="success">Em andamento</Badge>;

  const milestoneRow = (m: Milestone) => {
    const state = milestoneState(m, today, sch?.status ?? "active");
    const canAct = sch?.status === "active" && (m.status === "planned" || m.status === "done" || m.status === "skipped");
    const hint = m.kind === "exams" ? examMilestoneText(m) : null;
    return (
      <li key={m.id} className="min-w-0 space-y-2 py-3" data-testid={`marco-${m.day_offset}`} data-state={state}>
        <div className="min-w-0 space-y-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-foreground">{dayLabel(m.day_offset)}</span>
            <span className="min-w-0 break-words text-sm text-foreground">{m.title}</span>
            <Badge tone={TONE[state]}>{STATE_LABEL[state]}</Badge>
            <Badge tone="outline">{KIND_LABEL[m.kind]}</Badge>
          </div>
          <p className="min-w-0 break-words text-xs text-muted-foreground">
            {isoDateBRText(m.due_on)}
            {m.due_on !== m.original_due_on ? ` · era ${isoDateBRText(m.original_due_on)}` : ""}
            {m.note ? ` · ${m.note}` : ""}
          </p>
          {hint ? <p className="min-w-0 break-words text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        {canAct ? (
          <div className="flex min-w-0 flex-wrap gap-1">
            {m.status === "planned" ? (
              <>
                {m.kind === "exams" && m.status === "planned" && (!m.exam_order_id || (m.exam_total ?? 0) === 0) && clinical ? (
                  <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal" disabled={busy} aria-label={`Gerar pedido de exames: ${m.title}`} onClick={() => { setRaw(m.exam_names.join("\n")); setError(null); setDlg({ type: "exams", m }); }}>
                    <FlaskConical className="h-4 w-4" aria-hidden />Gerar pedido de exames
                  </Button>
                ) : null}
                {m.kind !== "exams" || clinical ? (
                  <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal" disabled={busy} aria-label={`Marcar feito: ${dayLabel(m.day_offset)} ${m.title}`} onClick={() => run(() => act.setStatus.mutateAsync({ id: m.id, status: "done" }))}>
                    <Check className="h-4 w-4" aria-hidden />Marcar feito
                  </Button>
                ) : null}
                <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal" disabled={busy} aria-label={`Enviar lembrete: ${dayLabel(m.day_offset)} ${m.title}`} onClick={() => setDlg({ type: "remind", m })}>
                  <Send className="h-4 w-4" aria-hidden />Enviar lembrete
                </Button>
                <Button size="sm" variant="ghost" className="h-auto min-h-8 whitespace-normal" disabled={busy} aria-label={`Pular: ${dayLabel(m.day_offset)} ${m.title}`} onClick={() => run(() => act.setStatus.mutateAsync({ id: m.id, status: "skipped" }))}>
                  <SkipForward className="h-4 w-4" aria-hidden />Pular
                </Button>
                <Button size="sm" variant="ghost" className="h-auto min-h-8 whitespace-normal" disabled={busy} aria-label={`Mudar data: ${dayLabel(m.day_offset)} ${m.title}`} onClick={() => { setDate(m.due_on); setError(null); setDlg({ type: "date", m }); }}>
                  Mudar data
                </Button>
              </>
            ) : (
              <Button size="sm" variant="ghost" className="h-auto min-h-8 whitespace-normal" disabled={busy} aria-label={`Reabrir: ${dayLabel(m.day_offset)} ${m.title}`} onClick={() => run(() => act.setStatus.mutateAsync({ id: m.id, status: "planned" }))}>
                <Undo2 className="h-4 w-4" aria-hidden />Reabrir
              </Button>
            )}
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <Card className="min-w-0" data-testid="cronograma">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex min-w-0 flex-wrap items-center gap-2 text-base">
          <CalendarRange className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span>Cronograma</span>
          {statusBadge}
        </CardTitle>
        <div className="flex min-w-0 flex-wrap gap-2">
          {!open && !isLoading && !isError ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => act.create.mutateAsync(null))}>
              {act.create.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {sch ? "Novo cronograma" : "Criar cronograma"}
            </Button>
          ) : null}
          {open && clinical && sch.status === "active" ? <Button size="sm" variant="outline" disabled={busy} onClick={() => { setError(null); setDlg({ type: "pause" }); }}><Pause className="h-4 w-4" aria-hidden />Pausar</Button> : null}
          {open && clinical && sch.status === "paused" ? <Button size="sm" variant="outline" disabled={busy} onClick={() => { setError(null); setDlg({ type: "resume" }); }}><Play className="h-4 w-4" aria-hidden />Retomar</Button> : null}
          {open && clinical ? <Button size="sm" variant="outline" disabled={busy} onClick={() => { setError(null); setDlg({ type: "discharge" }); }}>Dar alta</Button> : null}
          {isClinicAdmin ? <Button size="sm" variant="ghost" onClick={() => setDlg({ type: "template" })}>Modelo da clínica</Button> : null}
        </div>
      </CardHeader>
      <CardContent className="min-w-0 space-y-3">
        {isLoading ? <Skeleton className="h-16 w-full" /> : isError ? (
          <p className="text-sm text-muted-foreground">Não foi possível carregar. <button type="button" className="underline" onClick={() => refetch()}>Tentar de novo</button></p>
        ) : !sch ? (
          <p className="text-sm text-muted-foreground">Este paciente ainda não tem cronograma. Ele nasce no cadastro; para quem já existe, use “Criar cronograma”.</p>
        ) : (
          <>
            <p className="min-w-0 break-words text-xs text-muted-foreground">
              Início em {isoDateBRText(sch.start_date)}
              {sch.paused_days_total > 0 ? ` · ${sch.paused_days_total} ${sch.paused_days_total === 1 ? "dia" : "dias"} em pausa até agora` : ""}
            </p>
            {sch.status === "paused" ? <p className="text-sm text-muted-foreground">Marcos congelados: não aparecem no Hoje até retomar.</p> : null}
            <ol className="divide-y" aria-label={`Marcos do cronograma de ${patientName}`}>{ms.map(milestoneRow)}</ol>
          </>
        )}
        {error && !dlg ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        {ok && !dlg ? <p className="break-words text-sm text-success" role="status">{ok}</p> : null}
      </CardContent>

      {dlg && (dlg.type === "pause" || dlg.type === "resume" || dlg.type === "discharge") ? (
        <Dialog open onOpenChange={(o) => { if (!o) setDlg(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{dlg.type === "pause" ? "Pausar acompanhamento" : dlg.type === "resume" ? "Retomar acompanhamento" : "Dar alta"}</DialogTitle>
              <DialogDescription className="break-words">
                {dlg.type === "pause" ? `${patientName}: os marcos futuros ficam congelados e saem do Hoje. Ao retomar, as datas andam pelo tempo parado.`
                  : dlg.type === "resume" ? `${patientName} ficou ${resumeDays} ${resumeDays === 1 ? "dia" : "dias"} em pausa. ${shifted.length > 0 ? `As datas dos marcos futuros avançam ${resumeDays} ${resumeDays === 1 ? "dia" : "dias"}.` : "Nenhum marco futuro para deslocar."}`
                    : `${patientName}: o cronograma é encerrado, ${toCancel} ${toCancel === 1 ? "marco futuro é cancelado" : "marcos futuros são cancelados"} e o paciente sai das filas de retorno. O histórico fica na ficha.`}
              </DialogDescription>
            </DialogHeader>
            {dlg.type === "resume" && shifted.length > 0 ? (
              <DialogBody>
                <ul className="space-y-1 text-sm">
                  {resumeMilestones(ms, sch?.paused_on ?? today, today).filter((m, i) => m.due_on !== ms[i].due_on).map((m) => (
                    <li key={m.id} className="break-words">{dayLabel(m.day_offset)} · {isoDateBRText(ms.find((x) => x.id === m.id)?.due_on ?? "")} → {isoDateBRText(m.due_on)}</li>
                  ))}
                </ul>
              </DialogBody>
            ) : null}
            {error ? <p className="px-6 text-sm text-destructive" role="alert">{error}</p> : null}
            <DialogFooter className="flex-wrap">
              <Button variant="ghost" onClick={() => setDlg(null)}>Cancelar</Button>
              <Button disabled={busy} onClick={() => run(() => (dlg.type === "pause" ? act.pause.mutateAsync() : dlg.type === "resume" ? act.resume.mutateAsync() : act.discharge.mutateAsync()))}>
                {dlg.type === "pause" ? "Pausar" : dlg.type === "resume" ? "Retomar" : "Dar alta"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {dlg?.type === "date" ? (
        <Dialog open onOpenChange={(o) => { if (!o) setDlg(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Mudar data do marco</DialogTitle>
              <DialogDescription className="break-words">{dayLabel(dlg.m.day_offset)} · {dlg.m.title}. Só vale para {patientName}; o modelo da clínica não muda.</DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-1">
              <Label htmlFor="care-date">Nova data</Label>
              <Input id="care-date" type="date" className="w-auto max-w-full" value={date} onChange={(e) => setDate(e.target.value)} />
              {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
            </DialogBody>
            <DialogFooter className="flex-wrap">
              <Button variant="ghost" onClick={() => setDlg(null)}>Cancelar</Button>
              <Button disabled={busy || !date} onClick={() => run(() => act.reschedule.mutateAsync({ id: dlg.m.id, dueOn: date }), () => setOk(`Data de ${dlg.m.title} salva: ${isoDateBRText(date)}.`))}>Salvar data</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {dlg?.type === "exams" ? (
        <Dialog open onOpenChange={(o) => { if (!o) setDlg(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Pedido de exames do marco</DialogTitle>
              <DialogDescription className="break-words">{patientName}. Quando todos os exames chegarem (Recebido), o marco fica feito sozinho e sai do Hoje.</DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-1">
              <Label htmlFor="care-exams">Exames, um por linha</Label>
              <Textarea id="care-exams" rows={6} value={raw} placeholder={"Hemograma\nGlicemia\nTSH"} onChange={(e) => setRaw(e.target.value)} />
              {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
            </DialogBody>
            <DialogFooter className="flex-wrap">
              <Button variant="ghost" onClick={() => setDlg(null)}>Cancelar</Button>
              <Button disabled={busy} onClick={() => {
                const items = raw.split(/\n|;/).map((s) => s.trim()).filter(Boolean);
                if (items.length === 0) { setError("Escreva ao menos um exame (um por linha)."); return; }
                run(() => act.examOrder.mutateAsync({ id: dlg.m.id, items }));
              }}>Gerar pedido</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {dlg?.type === "remind" ? (
        <SendReminderDialog patientId={patientId} patientName={patientName} clinicId={clinicId} source="care" refId={dlg.m.id} dateIso={dlg.m.due_on}
          context={`${dayLabel(dlg.m.day_offset)} · ${dlg.m.title}`} onClose={() => setDlg(null)} />
      ) : null}

      {dlg?.type === "template" && clinicId ? <CareTemplateDialog clinicId={clinicId} onClose={() => setDlg(null)} /> : null}
    </Card>
  );
}
