import { useState } from "react";
import { ClipboardCheck, MessageSquareQuote } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useWorkoutHistory } from "@/hooks/useWorkoutHistory";
import {
  HISTORY_EMPTY_TEXT, HISTORY_PERIODS, HISTORY_PREVIEW, doneText, durationText, prescribedText, sessionSummary, sessionTitle, setsDiffText,
  type HistoryExercise, type HistoryPeriod, type HistorySession,
} from "@/lib/domain/workoutHistory";

function ExerciseBlock({ e }: { e: HistoryExercise }) {
  const diff = setsDiffText(e.prescribed, e.done);
  return (
    <li className="min-w-0 space-y-1 py-2" data-testid="wh-exercise">
      <p className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">{e.exercise_name}</p>
      <p className="text-xs text-muted-foreground" data-testid="wh-prescribed">{prescribedText(e.prescribed)}</p>
      <p className="text-xs text-foreground" data-testid="wh-done">
        <span className="font-semibold">{doneText(e.done)}</span>
        {diff ? <span className="text-muted-foreground"> ({diff})</span> : null}
      </p>
      {e.note ? (
        <p className="flex items-start gap-1.5 rounded-md border-l-4 border-warning bg-warning/10 px-2 py-1.5 text-sm text-foreground [overflow-wrap:anywhere]" data-testid="wh-note">
          <MessageSquareQuote className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
          <span><span className="font-semibold">Nota do paciente:</span> {e.note}</span>
        </p>
      ) : null}
    </li>
  );
}

function SessionBlock({ s }: { s: HistorySession }) {
  return (
    <section className="min-w-0 rounded-lg border p-3" aria-label={sessionTitle(s)} data-testid="wh-session">
      <h4 className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{sessionTitle(s)}</h4>
      <p className="text-xs text-muted-foreground" data-testid="wh-summary">{sessionSummary(s)}</p>
      {s.exercises.length ? <ul className="mt-1 divide-y">{s.exercises.map((e, i) => <ExerciseBlock key={`${e.workout_exercise_id ?? e.exercise_name}-${i}`} e={e} />)}</ul> : <p className="mt-1 text-xs text-muted-foreground">Sem séries marcadas neste treino{durationText(s.duration_min) ? ` (${durationText(s.duration_min)})` : ""}.</p>}
    </section>
  );
}

/**
 * "Feito pelo paciente" na ficha, aba Treino (Quadro #3118): as sessões que o paciente gravou pelo app, com o prescrito ao lado do feito por
 * exercício (carga × repetições por série, séries extras) e a nota dele em destaque. Cartões em vez de tabela, para caber no celular.
 */
export function WorkoutHistoryCard({ patientId }: { patientId: string }) {
  const [days, setDays] = useState<HistoryPeriod>(30);
  const [all, setAll] = useState(false);
  const { data, isLoading, isError, refetch } = useWorkoutHistory(patientId, days);
  const sessions = data?.sessions ?? [];
  const shown = all ? sessions : sessions.slice(0, HISTORY_PREVIEW);
  return (
    <Card data-testid="workout-history-card">
      <CardHeader className="space-y-2">
        <CardTitle className="flex items-center gap-2 text-base"><ClipboardCheck className="h-4 w-4 text-primary" aria-hidden />Feito pelo paciente</CardTitle>
        <div role="group" aria-label="Período do histórico de treinos" className="grid grid-cols-2 gap-1">
          {HISTORY_PERIODS.map((p) => (
            <Button key={p} type="button" size="sm" variant={p === days ? "default" : "outline"} aria-pressed={p === days} onClick={() => { setDays(p); setAll(false); }} className="min-w-0 whitespace-nowrap px-1 text-xs">Últimos {p} dias</Button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading ? <p className="text-sm text-muted-foreground" aria-busy="true">Carregando os treinos feitos…</p> : null}
        {isError && !isLoading ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="text-destructive">Não foi possível carregar os treinos feitos.</span><Button type="button" size="sm" variant="outline" onClick={() => refetch()}>Tentar de novo</Button></div>
        ) : null}
        {data && !isLoading && !sessions.length ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground" data-testid="wh-empty">{HISTORY_EMPTY_TEXT}</p> : null}
        {shown.map((s) => <SessionBlock key={s.id} s={s} />)}
        {sessions.length > HISTORY_PREVIEW ? (
          <Button type="button" variant="outline" size="sm" className="w-full" data-testid="wh-more" onClick={() => setAll((v) => !v)}>
            {all ? "Mostrar só os mais recentes" : `Mostrar todos (${sessions.length})`}
          </Button>
        ) : null}
        {data && sessions.length ? <p className="text-[11px] text-muted-foreground">Carga em kg × repetições feitas; “corpo” = peso do corpo. O prescrito é o da ficha de hoje.</p> : null}
      </CardContent>
    </Card>
  );
}
