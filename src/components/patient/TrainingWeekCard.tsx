import { useState } from "react";
import { Accessibility, CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, CircleHelp, Dumbbell, HeartPulse, Minus, Moon, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useSaveTrainingGoals, useTrainingWeek } from "@/hooks/useTrainingWeek";
import {
  CARDIO_GOAL_MAX, CARDIO_GOAL_MIN, STATE_HELP, STATE_LABEL, STRENGTH_GOAL_MAX, WEEKDAY_SHORT, cardioSub, cardioText, coverageText, dayAria, dayBR, mobilitySub, mobilityText, parseIntIn,
  strengthSourceNote, strengthSub, strengthText, weekLabel, type DayState, type TrainingWeek,
} from "@/lib/domain/trainingWeek";

const STATE_ICON: Record<DayState, LucideIcon> = {
  realizado: CheckCircle2, parcial: CircleDashed, planejado: CalendarClock, sem_registro: CircleHelp, descanso: Moon, nada_previsto: Minus,
};
const STATE_CLASS: Record<DayState, string> = {
  realizado: "border-success/50 bg-success/10 text-success",
  parcial: "border-warning/60 bg-warning/10 text-foreground",
  planejado: "border-primary/40 bg-primary/5 text-primary",
  sem_registro: "border-dashed border-muted-foreground/50 text-muted-foreground",
  descanso: "border-info/40 bg-info/10 text-foreground",
  nada_previsto: "border-border text-muted-foreground",
};

function Block({ icon: Icon, title, main, sub, pct, label, note, testId }: { icon: LucideIcon; title: string; main: string; sub: string; pct: number | null; label: string; note?: string | null; testId: string }) {
  return (
    <div className="min-w-0 space-y-1.5 rounded-lg border p-3" data-testid={testId}>
      <p className="flex items-center gap-1.5 text-sm font-medium text-foreground"><Icon className="h-4 w-4 text-primary" aria-hidden />{title}</p>
      <p className="text-xl font-semibold text-foreground" data-testid={`${testId}-main`}>{main}</p>
      {pct != null ? (
        <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      <p className="break-words text-xs text-muted-foreground">{sub}</p>
      {note ? <p className="break-words text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

function GoalsForm({ patientId, week }: { patientId: string; week: TrainingWeek }) {
  const save = useSaveTrainingGoals(patientId);
  const initial = { s: week.strength.goal_source === "definida" && week.strength.goal != null ? String(week.strength.goal) : "", c: week.cardio.goal != null ? String(week.cardio.goal) : "", m: week.mobility.goal != null ? String(week.mobility.goal) : "" };
  const [draft, setDraft] = useState<typeof initial | null>(null);
  const v = draft ?? initial;
  const s = v.s.trim() === "" ? null : parseIntIn(v.s, 1, STRENGTH_GOAL_MAX);
  const c = v.c.trim() === "" ? null : parseIntIn(v.c, CARDIO_GOAL_MIN, CARDIO_GOAL_MAX);
  const m = v.m.trim() === "" ? null : parseIntIn(v.m, 1, STRENGTH_GOAL_MAX);
  const invalid = (v.s.trim() !== "" && s == null) || (v.c.trim() !== "" && c == null) || (v.m.trim() !== "" && m == null);
  const set = (k: "s" | "c" | "m", val: string) => setDraft({ ...v, [k]: val });
  return (
    <form
      noValidate
      className="space-y-2 rounded-lg border p-3" aria-label="Definir as metas da semana"
      onSubmit={(e) => { e.preventDefault(); if (invalid) return; save.mutate({ strength: s, cardio: c, mobility: m, mobilityChanged: v.m !== initial.m }, { onSuccess: () => setDraft(null) }); }}
    >
      <p className="text-sm font-medium text-foreground">Metas semanais</p>
      <p className="text-xs text-muted-foreground">Deixe em branco para ficar sem meta. Sem meta de força, vale o plano de treino ativo.</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
          Força (sessões por semana)
          <Input type="number" inputMode="numeric" min={1} max={STRENGTH_GOAL_MAX} value={v.s} onChange={(e) => set("s", e.target.value)} placeholder={week.strength.goal_source === "plano" ? `Do plano: ${week.strength.goal}` : "Sem meta"} />
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
          Cardio (minutos por semana)
          <Input type="number" inputMode="numeric" min={CARDIO_GOAL_MIN} max={CARDIO_GOAL_MAX} value={v.c} onChange={(e) => set("c", e.target.value)} placeholder="Sem meta" />
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
          Mobilidade (sessões por semana)
          <Input type="number" inputMode="numeric" min={1} max={STRENGTH_GOAL_MAX} value={v.m} onChange={(e) => set("m", e.target.value)} placeholder="Sem meta" />
        </label>
      </div>
      {invalid ? <p role="alert" className="text-xs text-destructive">Força e mobilidade: de 1 a {STRENGTH_GOAL_MAX}. Cardio: de {CARDIO_GOAL_MIN} a {CARDIO_GOAL_MAX} minutos.</p> : null}
      {save.isError ? <p role="alert" className="text-xs text-destructive">Não foi possível salvar as metas.</p> : null}
      <Button type="submit" size="sm" disabled={invalid || save.isPending || draft == null}>Salvar metas</Button>
    </form>
  );
}

/**
 * Semana de treinamento na ficha, aba Treino (cartão 2055, Entrega 2): força, cardio e mobilidade (realizado x meta, extras à parte), calendário do dia,
 * registros da semana e navegação para semanas anteriores. Sem meta = "Sem meta" (nunca 0%). As contas vêm prontas do servidor (uma chamada por semana).
 */
export function TrainingWeekCard({ patientId }: { patientId: string }) {
  const [weekStart, setWeekStart] = useState<string | null>(null);
  const { data: week, isLoading, isError, refetch } = useTrainingWeek(patientId, weekStart);

  if (isLoading) return <Card><CardContent className="p-4 text-sm text-muted-foreground" aria-busy="true">Carregando a semana de treinamento…</CardContent></Card>;
  if (isError || !week) {
    return (
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
          <span className="text-destructive">Não foi possível carregar a semana de treinamento.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => refetch()}>Tentar de novo</Button>
        </CardContent>
      </Card>
    );
  }
  const states = Array.from(new Set(week.days.map((d) => d.state)));
  return (
    <Card data-testid="training-week-card">
      <CardHeader className="space-y-2">
        <CardTitle className="flex items-center gap-2 text-base"><Dumbbell className="h-4 w-4 text-primary" aria-hidden />Semana de treinamento</CardTitle>
        <div className="flex items-center justify-between gap-2">
          <Button type="button" size="sm" variant="outline" aria-label="Semana anterior" onClick={() => setWeekStart(week.prev_week)}><ChevronLeft className="h-4 w-4" aria-hidden /></Button>
          <span className="min-w-0 text-center text-xs text-muted-foreground" data-testid="training-week-range">{weekLabel(week)}</span>
          <Button type="button" size="sm" variant="outline" aria-label="Próxima semana" disabled={week.next_week == null} onClick={() => setWeekStart(week.next_week)}><ChevronRight className="h-4 w-4" aria-hidden /></Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Block icon={Dumbbell} title="Força" main={strengthText(week.strength)} sub={strengthSub(week.strength)} pct={week.strength.pct} label="Sessões de força da semana" note={strengthSourceNote(week.strength)} testId="tw-strength" />
          <Block icon={HeartPulse} title="Cardio" main={cardioText(week.cardio)} sub={cardioSub(week.cardio)} pct={week.cardio.pct} label="Minutos de cardio da semana" testId="tw-cardio" />
          <Block icon={Accessibility} title="Mobilidade" main={mobilityText(week.mobility)} sub={mobilitySub(week.mobility)} pct={week.mobility.pct} label="Sessões de mobilidade da semana" testId="tw-mobility" />
        </div>

        <div className="space-y-2">
          <ul className="grid grid-cols-7 gap-0.5 sm:gap-1" aria-label="Calendário da semana" data-testid="tw-calendar">
            {week.days.map((d) => {
              const Icon = STATE_ICON[d.state];
              return (
                <li key={d.date} aria-label={dayAria(d)} data-state={d.state} className={`flex min-w-0 flex-col items-center gap-0.5 rounded-md border px-0 py-1.5 text-center ${STATE_CLASS[d.state]} ${d.is_today ? "ring-2 ring-primary" : ""}`}>
                  <span className="text-[10px] font-medium uppercase">{WEEKDAY_SHORT[d.dow - 1]}</span>
                  <span className="text-xs font-semibold">{dayBR(d.date).slice(0, 2)}</span>
                  <Icon className="h-4 w-4" aria-hidden />
                  <span className="w-full whitespace-pre-line text-[9px] leading-tight tracking-tight [overflow-wrap:normal] [word-break:keep-all] sm:text-[10px]">{STATE_LABEL[d.state].replace(" ", "\n")}</span>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted-foreground" data-testid="tw-legend">{states.map((s) => `${STATE_LABEL[s]}: ${STATE_HELP[s]}`).join(" · ")}</p>
        </div>

        <p className="text-sm text-foreground" data-testid="tw-coverage">{coverageText(week.coverage)}</p>
        <p className="text-xs text-muted-foreground">Falta de registro não prova que a pessoa deixou de treinar. Treinos além da meta aparecem como extras e o cumprimento nunca passa do máximo.</p>

        {week.can_set_goal ? <GoalsForm key={`${week.strength.goal}-${week.strength.goal_source}-${week.cardio.goal}-${week.mobility.goal}`} patientId={patientId} week={week} /> : null}
      </CardContent>
    </Card>
  );
}
