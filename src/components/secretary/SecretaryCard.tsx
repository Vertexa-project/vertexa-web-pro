// Bloco "Secretária" do Hoje (Quadro #2114 · E6): Exames pendentes, Retornos a marcar e Tarefas, numa chamada só (secretary_queue).
// Recepção vê o mesmo bloco SEM ficha: nome, o que falta e prazo (o servidor já devolve só isso). "Chamar no app" só abre Mensagens, e só para quem acessa as conversas (a recepção usa "Enviar lembrete").
import { useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarClock, CalendarRange, Check, ClipboardList, FlaskConical, Send } from "lucide-react";

import { NewTaskBox } from "./NewTaskBox";
import { SendReminderDialog } from "@/components/comms/SendReminderDialog";
import { ErrorState } from "@/components/feedback/ErrorState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCompleteCareMilestone, useCompleteExamReminder, useCompleteTask, useMarkReturnDone, useSecretaryQueue, useSetExamItem } from "@/hooks/useSecretary";
import {
  dueInfo, examLineTitle, examMissingText, examProgressText, pendingNames, sortQueue,
  type CareQueueRow, type ExamQueueRow, type ReturnQueueRow, type TaskQueueRow,
} from "@/lib/domain/secretary";

import { dayLabel, examMilestoneText } from "@/lib/domain/careSchedule";

const MAX_ROWS = 5;

interface RowProps {
  patientId: string | null;
  patientName: string | null;
  clinical: boolean;
  lines: ReactNode;
  due: ReturnType<typeof dueInfo>;
  badge?: ReactNode;
  actions: ReactNode;
  /** Lembrete pelo app/e-mail (E8). Só para linha de paciente. */
  remind?: { clinicId: string; source: "care" | "secretary" | "reminder"; refId: string | null; dateIso: string | null; context: string };
}

function QueueRow({ patientId, patientName, clinical, lines, due, badge, actions, remind }: RowProps) {
  const navigate = useNavigate();
  const [reminding, setReminding] = useState(false);
  const name = patientName ?? "Clínica";
  return (
    <li className="min-w-0 space-y-2 py-3">
      <div className="min-w-0 space-y-0.5">
        <p className="break-words text-sm font-medium text-foreground">{name}</p>
        <div className="min-w-0 break-words text-xs text-muted-foreground">{lines}</div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="min-w-0 break-words">{due.text}</span>
          {due.overdue ? <Badge tone="destructive">Atrasado</Badge> : due.today ? <Badge tone="warning">Hoje</Badge> : null}
          {badge}
        </div>
      </div>
      <div className="flex min-w-0 flex-wrap gap-1">
        {actions}
        {patientId && clinical ? (
          <Button size="sm" variant="ghost" className="h-auto min-h-8 whitespace-normal" aria-label={`Abrir ficha: ${name}`} onClick={() => navigate(`/pacientes/${patientId}`)}>Abrir ficha</Button>
        ) : null}
        {patientId && remind ? (
          <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal" aria-label={`Enviar lembrete: ${name}`} onClick={() => setReminding(true)}>
            <Send className="h-4 w-4" aria-hidden />Enviar lembrete
          </Button>
        ) : null}
        {patientId && clinical ? (
          <Button size="sm" variant="ghost" className="h-auto min-h-8 whitespace-normal" aria-label={`Chamar no app: ${name}`} onClick={() => navigate(`/mensagens?patient=${patientId}`)}>Chamar no app</Button>
        ) : null}
      </div>
      {reminding && patientId && remind ? (
        <SendReminderDialog patientId={patientId} patientName={name} clinicId={remind.clinicId} source={remind.source} refId={remind.refId} dateIso={remind.dateIso}
          context={remind.context} onClose={() => setReminding(false)} />
      ) : null}
    </li>
  );
}

function Section({ icon, title, count, empty, children, extra }: { icon: ReactNode; title: string; count: number; empty: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <section className="min-w-0 space-y-1" aria-label={title}>
      <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
        {icon}
        <span>{title}</span>
        <Badge tone={count > 0 ? "warning" : "muted"}>{count}</Badge>
      </h3>
      {count === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : <ul className="divide-y">{children}</ul>}
      {extra}
    </section>
  );
}

export function SecretaryCard({ clinicId }: { clinicId: string | null }) {
  const { data, isLoading, isError, refetch } = useSecretaryQueue(clinicId);
  const setItem = useSetExamItem();
  const doneReminder = useCompleteExamReminder();
  const markReturn = useMarkReturnDone();
  const doneTask = useCompleteTask();
  const doneCare = useCompleteCareMilestone();
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ exams: boolean; returns: boolean; tasks: boolean; care: boolean }>({ exams: false, returns: false, tasks: false, care: false });

  const lists = useMemo(() => {
    const today = data?.today ?? "";
    return {
      exams: data ? sortQueue(data.exams, today) : [],
      returns: data ? sortQueue(data.returns, today) : [],
      care: data ? sortQueue(data.care, today) : [],
      tasks: data ? sortQueue(data.tasks.map((t) => ({ ...t, patient_name: t.patient_name ?? null })), today) : [],
    };
  }, [data]);

  const run = (fn: () => Promise<unknown>) => {
    setError(null);
    fn().catch(() => setError("Não foi possível concluir. Tente novamente."));
  };
  const more = (key: "exams" | "returns" | "tasks" | "care", total: number) =>
    total > MAX_ROWS && !open[key] ? (
      <Button size="sm" variant="ghost" className="w-full justify-center text-muted-foreground" onClick={() => setOpen((o) => ({ ...o, [key]: true }))}>
        Ver mais {total - MAX_ROWS}
      </Button>
    ) : null;
  const cut = <T,>(key: "exams" | "returns" | "tasks" | "care", rows: T[]): T[] => (open[key] ? rows : rows.slice(0, MAX_ROWS));

  if (!clinicId) return null;
  const clinical = data?.clinical ?? false;
  const today = data?.today ?? "";

  const examRow = (r: ExamQueueRow) => (
    <QueueRow
      key={r.key}
      patientId={r.patient_id}
      patientName={r.patient_name}
      clinical={clinical}
      due={dueInfo(r.due_on, today)}
      remind={{ clinicId, source: r.source === "reminder" ? "reminder" : "secretary", refId: r.reminder_id ?? r.order_id ?? null, dateIso: r.due_on, context: clinical ? examLineTitle(r) : "Exames pendentes" }}
      lines={
        <>
          <span className="block">{examLineTitle(r)}</span>
          {r.source === "order" ? <span className="block">Falta: {pendingNames(r.pending)}</span> : null}
        </>
      }
      badge={<Badge tone="muted" data-testid="exame-contador">{examProgressText(r.delivered, r.total)}{r.source === "order" ? ` · ${examMissingText(r.total - r.delivered)}` : ""}</Badge>}
      actions={
        clinical ? (
          r.source === "reminder" && r.reminder_id ? (
            <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal" disabled={doneReminder.isPending} aria-label={`Marcar feito: ${examLineTitle(r)} de ${r.patient_name}`} onClick={() => run(() => doneReminder.mutateAsync(r.reminder_id as string))}>
              <Check className="h-4 w-4" aria-hidden />Marcar feito
            </Button>
          ) : (
            r.pending.slice(0, 3).map((p) => (
              <Button key={p.id} size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal text-left" disabled={setItem.isPending} aria-label={`Recebido: ${p.name} de ${r.patient_name}`} onClick={() => run(() => setItem.mutateAsync({ itemId: p.id, status: "received" }))}>
                <Check className="h-4 w-4" aria-hidden />Recebido: {p.name}
              </Button>
            ))
          )
        ) : null
      }
    />
  );

  const returnRow = (r: ReturnQueueRow) => (
    <QueueRow
      key={r.key}
      patientId={r.patient_id}
      patientName={r.patient_name}
      clinical={clinical}
      due={dueInfo(r.due_on, today)}
      remind={{ clinicId, source: "reminder", refId: r.reminder_id, dateIso: r.due_on, context: "Retorno" }}
      lines={r.last_visit_on ? <span>Sem próxima consulta marcada · última em {r.last_visit_on.split("-").reverse().join("/")}</span> : r.title ? <span>{r.title} · do relatório de retorno</span> : <span>Retorno combinado, ainda sem consulta marcada</span>}
      actions={
        r.milestone_id && r.milestone_kind === "exams" && !clinical ? null : (
        <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal" disabled={markReturn.isPending || doneCare.isPending} aria-label={`Marcar feito: ${r.title ?? "retorno"} de ${r.patient_name}`} onClick={() => run(() => (r.milestone_id ? doneCare.mutateAsync(r.milestone_id) : markReturn.mutateAsync(r.patient_id)))}>
          <Check className="h-4 w-4" aria-hidden />Marcar feito
        </Button>
        )
      }
    />
  );

  const careRow = (c: CareQueueRow) => {
    const hint = examMilestoneText({ exam_order_id: c.exam_order_id, exam_total: c.exam_total, exam_delivered: c.exam_delivered, status: "planned", auto_done: false });
    return (
      <QueueRow
        key={c.id}
        patientId={c.patient_id}
        patientName={c.patient_name}
        clinical={clinical}
        due={dueInfo(c.due_on, today)}
        remind={{ clinicId, source: "care", refId: c.id, dateIso: c.due_on, context: `${dayLabel(c.day_offset)} · ${c.title}` }}
        lines={<><span className="block">{dayLabel(c.day_offset)} · {c.title}</span>{c.kind === "exams" && hint ? <span className="block">{hint}</span> : null}</>}
        actions={
          c.kind !== "exams" || clinical ? (
            <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal" disabled={doneCare.isPending} aria-label={`Marcar feito: ${dayLabel(c.day_offset)} ${c.title} de ${c.patient_name}`} onClick={() => run(() => doneCare.mutateAsync(c.id))}>
              <Check className="h-4 w-4" aria-hidden />Marcar feito
            </Button>
          ) : null
        }
      />
    );
  };

  const taskRow = (t: TaskQueueRow) => (
    <QueueRow
      key={t.id}
      patientId={t.patient_id}
      patientName={t.patient_name}
      clinical={clinical}
      due={dueInfo(t.due_on, today)}
      lines={<span>{t.title}</span>}
      actions={
        <Button size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal" disabled={doneTask.isPending} aria-label={`Marcar feito: ${t.title}`} onClick={() => run(() => doneTask.mutateAsync({ id: t.id, done: true }))}>
          <Check className="h-4 w-4" aria-hidden />Marcar feito
        </Button>
      }
    />
  );

  return (
    <Card className="min-w-0" data-testid="secretaria">
      <CardHeader className="space-y-1">
        <CardTitle>Secretária</CardTitle>
        <p className="text-sm text-muted-foreground">
          {clinical ? "Exames que faltam, marcos do cronograma, retornos a marcar e tarefas. Atrasado primeiro." : "O que está faltando e até quando. Atrasado primeiro."}
        </p>
      </CardHeader>
      <CardContent className="min-w-0 space-y-5">
        <NewTaskBox clinicId={clinicId} />
        {isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : isError || !data ? (
          <ErrorState onRetry={() => refetch()} />
        ) : (
          <>
            <Section icon={<FlaskConical className="h-4 w-4 text-muted-foreground" aria-hidden />} title="Exames pendentes" count={lists.exams.length} empty="Nenhum exame pendente." extra={more("exams", lists.exams.length)}>
              {cut("exams", lists.exams).map(examRow)}
            </Section>
            <Section icon={<CalendarRange className="h-4 w-4 text-muted-foreground" aria-hidden />} title="Cronograma" count={lists.care.length} empty="Nenhum marco do cronograma para hoje." extra={more("care", lists.care.length)}>
              {cut("care", lists.care).map(careRow)}
            </Section>
            <Section icon={<CalendarClock className="h-4 w-4 text-muted-foreground" aria-hidden />} title="Retornos a marcar" count={lists.returns.length} empty="Nenhum retorno a marcar." extra={more("returns", lists.returns.length)}>
              {cut("returns", lists.returns).map(returnRow)}
            </Section>
            <Section icon={<ClipboardList className="h-4 w-4 text-muted-foreground" aria-hidden />} title="Tarefas" count={lists.tasks.length} empty="Nenhuma tarefa aberta." extra={more("tasks", lists.tasks.length)}>
              {cut("tasks", lists.tasks).map(taskRow)}
            </Section>
          </>
        )}
        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
      </CardContent>
    </Card>
  );
}
