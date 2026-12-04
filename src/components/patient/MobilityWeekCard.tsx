import { useState } from "react";
import { Accessibility } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useMobilityWeek, useSetMobilityGoal } from "@/hooks/useMobility";
import { CONTEXT_LABEL, dayBR, GOAL_MAX, mobilityProgressText, parseGoal, regionsText, sessionsText } from "@/lib/domain/mobility";

/**
 * Mobilidade da semana na ficha, ao lado do treino (cartão 2055, Entrega 1): sessões feitas / meta semanal.
 * Sem meta mostra "Sem meta" (nunca 0%). Só conta o que a paciente registrou: nada aqui mede ganho de amplitude.
 * Quem define a meta é o servidor que diz (educador físico/fisioterapeuta com vínculo ou admin); aqui só some o campo quando não pode.
 */
export function MobilityWeekCard({ patientId }: { patientId: string }) {
  const { data: week, isLoading, isError, refetch } = useMobilityWeek(patientId);
  const setGoal = useSetMobilityGoal(patientId);
  const [draft, setDraft] = useState<string | null>(null);

  if (isLoading) return <Card><CardContent className="p-4 text-sm text-muted-foreground" aria-busy="true">Carregando a mobilidade da semana…</CardContent></Card>;
  if (isError || !week) {
    return (
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
          <span className="text-destructive">Não foi possível carregar a mobilidade da semana.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => refetch()}>Tentar de novo</Button>
        </CardContent>
      </Card>
    );
  }

  const value = draft ?? (week.goal != null ? String(week.goal) : "");
  const parsed = parseGoal(value);
  const save = (sessions: number | null) => setGoal.mutate(sessions, { onSuccess: () => setDraft(null) });

  return (
    <Card data-testid="mobility-week-card">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Accessibility className="h-4 w-4 text-primary" aria-hidden />
          Mobilidade da semana
        </CardTitle>
        <span className="text-xs text-muted-foreground">{dayBR(week.week_start)} a {dayBR(week.week_end)}</span>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <p className="text-2xl font-semibold text-foreground" data-testid="mobility-progress">{mobilityProgressText(week)}</p>
          {week.goal != null && week.pct != null ? (
            <div role="progressbar" aria-label="Sessões de mobilidade da semana" aria-valuemin={0} aria-valuemax={week.goal} aria-valuenow={Math.min(week.done, week.goal)} className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${week.pct}%` }} />
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {sessionsText(week.done)} · {week.minutes} min registrados
            {week.extra > 0 ? ` · ${week.extra} além da meta` : ""}
          </p>
        </div>

        {week.can_set_goal ? (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (parsed != null) save(parsed); }} aria-label="Definir a meta de mobilidade">
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
              Meta semanal (sessões por semana)
              <Input type="number" inputMode="numeric" min={1} max={GOAL_MAX} value={value} onChange={(e) => setDraft(e.target.value)} className="w-32" placeholder="Sem meta" />
            </label>
            <Button type="submit" size="sm" disabled={parsed == null || setGoal.isPending}>Salvar meta</Button>
            {week.goal != null ? <Button type="button" size="sm" variant="outline" disabled={setGoal.isPending} onClick={() => save(null)}>Tirar meta</Button> : null}
            {draft != null && draft.trim() !== "" && parsed == null ? <p role="alert" className="w-full text-xs text-destructive">Use um número de 1 a {GOAL_MAX}.</p> : null}
            {setGoal.isError ? <p role="alert" className="w-full text-xs text-destructive">Não foi possível salvar a meta.</p> : null}
          </form>
        ) : null}

        {week.sessions.length > 0 ? (
          <ul className="divide-y rounded-lg border text-sm" aria-label="Sessões de mobilidade da semana">
            {week.sessions.map((s) => (
              <li key={s.id} className="space-y-1 px-3 py-2">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium text-foreground">{dayBR(s.performed_on)}</span>
                  <span className="text-muted-foreground">{s.duration_min} min · dificuldade {s.difficulty}/10</span>
                  {s.context !== "independente" ? <Badge tone="info">{CONTEXT_LABEL[s.context]}</Badge> : null}
                </div>
                <p className="min-w-0 break-words text-xs text-muted-foreground">
                  {regionsText(s.regions)}
                  {s.exercises.length > 0 ? ` · ${s.exercises.map((x) => x.name).join(", ")}` : ""}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhuma sessão de mobilidade registrada nesta semana.</p>
        )}
        <p className="text-xs text-muted-foreground">Mostra o que o paciente registrou no app. Não mede nem sugere ganho de amplitude.</p>
      </CardContent>
    </Card>
  );
}
