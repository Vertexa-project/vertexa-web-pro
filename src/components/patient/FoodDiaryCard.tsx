import { useState } from "react";
import { Camera, ChevronDown, ChevronUp, Info, Target } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useFoodDiary } from "@/hooks/useFoodDiary";
import { getFoodPhotoUrl } from "@/lib/api/foodDiary";
import {
  PERIODS, SLOT_LABEL, SOURCE_LABEL, SOURCE_NOTE_EXAMPLE, dayLabel, dayStatus, gramsText, kcalText, periodRange, statusMessage,
  type DiaryDay, type FoodDiary, type FoodEntryRow,
} from "@/lib/domain/foodDiary";

const WRAP = "[overflow-wrap:anywhere]";
const BAR: Record<string, string> = { dentro: "bg-success", abaixo: "bg-warning", acima: "bg-destructive", sem_meta: "bg-muted-foreground/40" };

function PhotoButton({ path }: { path: string }) {
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const open = async () => {
    setState("loading");
    try {
      const url = await getFoodPhotoUrl(path);
      window.open(url, "_blank", "noopener,noreferrer");
      setState("idle");
    } catch {
      setState("error");
    }
  };
  return (
    <span className="inline-flex items-center gap-2">
      <Button type="button" variant="outline" size="sm" onClick={open} disabled={state === "loading"}><Camera className="h-4 w-4" aria-hidden /> Ver foto do prato</Button>
      {state === "error" ? <span role="alert" className="text-xs text-destructive">Não foi possível abrir a foto.</span> : null}
    </span>
  );
}

function Entry({ e }: { e: FoodEntryRow }) {
  return (
    <li className="rounded-md border bg-background p-3 text-sm" data-testid="food-entry">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="font-medium text-foreground">{SLOT_LABEL[e.meal_slot]}{e.eaten_time ? <span className="ml-1 text-xs font-normal text-muted-foreground">{e.eaten_time.slice(0, 5)}</span> : null}</p>
        <p className="font-medium text-foreground">{kcalText(e.kcal)}</p>
      </div>
      {e.note ? <p className={`mt-1 text-muted-foreground ${WRAP}`}>“{e.note}”</p> : null}
      {e.items.length > 0 ? (
        <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
          {e.items.map((i, k) => (
            <li key={k} className={`flex flex-wrap justify-between gap-x-2 ${WRAP}`}><span>{i.name}{i.quantity_text ? ` · ${i.quantity_text}` : ""}</span><span>{kcalText(i.kcal)} · P {gramsText(i.protein_g)} · C {gramsText(i.carb_g)} · G {gramsText(i.fat_g)}</span></li>
          ))}
        </ul>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="rounded-md bg-muted px-2 py-0.5" data-testid="food-entry-source">{SOURCE_LABEL[e.source]}</span>
        {e.source === "estimativa_exemplo" ? <span>{SOURCE_NOTE_EXAMPLE}</span> : null}
        {e.photo_path ? <PhotoButton path={e.photo_path} /> : null}
      </div>
    </li>
  );
}

function Day({ day, target }: { day: DiaryDay; target: FoodDiary["target"] }) {
  const [open, setOpen] = useState(false);
  const goal = target?.kcal ?? null;
  const status = dayStatus(day.total.kcal, goal);
  const pct = goal ? Math.min(100, Math.round((day.total.kcal / goal) * 100)) : 0;
  return (
    <li className="rounded-lg border p-3" data-testid={`diary-day-${day.day}`}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full min-h-11 items-start justify-between gap-3 text-left">
        <span className="min-w-0">
          <span className="block text-sm font-semibold capitalize text-foreground">{dayLabel(day.day)}</span>
          <span className="block text-lg font-semibold text-foreground" data-testid="diary-day-total">{kcalText(day.total.kcal)}</span>
        </span>
        {open ? <ChevronUp className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden /> : <ChevronDown className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />}
      </button>
      {goal ? <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden><div className={`h-full ${BAR[status]}`} style={{ width: `${pct}%` }} /></div> : null}
      <p className="mt-2 flex items-start gap-2 text-sm" data-testid="diary-day-status"><Target className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /><span className={WRAP}>{statusMessage(day.total.kcal, goal)}</span></p>
      <p className="mt-1 text-xs text-muted-foreground" data-testid="diary-day-split">
        Plano seguido: {kcalText(day.plan.kcal)} ({day.plan.meals_done} {day.plan.meals_done === 1 ? "refeição marcada" : "refeições marcadas"}) · Registros livres: {kcalText(day.free.kcal)} ({day.free.count})
      </p>
      <p className="mt-1 text-xs text-muted-foreground">Proteína {gramsText(day.total.protein_g)}{target?.protein_g != null ? ` de ${target.protein_g} g` : ""} · Carboidrato {gramsText(day.total.carb_g)}{target?.carb_g != null ? ` de ${target.carb_g} g` : ""} · Gordura {gramsText(day.total.fat_g)}{target?.fat_g != null ? ` de ${target.fat_g} g` : ""}</p>
      {day.plan.incomplete_meals > 0 ? <p role="status" className={`mt-1 flex items-start gap-2 text-xs text-muted-foreground ${WRAP}`}><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{day.plan.incomplete_meals} {day.plan.incomplete_meals === 1 ? "refeição do plano está" : "refeições do plano estão"} sem valores nutricionais completos; o total pode estar menor que o real.</p> : null}
      {open ? (
        <div className="mt-3 space-y-3" data-testid="diary-day-detail">
          {day.plan.meals.length > 0 ? (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Refeições do plano marcadas como feitas</p>
              <ul className="mt-1 space-y-0.5 text-sm">
                {day.plan.meals.map((m) => <li key={m.meal_id} className="flex flex-wrap justify-between gap-x-2"><span className={WRAP}>{m.time ? `${m.time} · ` : ""}{m.name ?? "Refeição"}{m.option > 1 ? ` (opção ${m.option})` : ""}</span><span className="text-muted-foreground">{m.kcal != null ? kcalText(m.kcal) : "sem calorias"}</span></li>)}
              </ul>
            </div>
          ) : null}
          {day.entries.length > 0 ? (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">O que o paciente registrou</p>
              <ul className="mt-1 space-y-2">{day.entries.map((e) => <Entry key={e.id} e={e} />)}</ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** Ficha › Dieta › "Diário alimentar": dias, total contra a meta e o que o paciente registrou. Só leitura; Recepção e Financeiro não veem (a RPC nega e o bloco some). */
export function FoodDiaryCard({ patientId }: { patientId: string }) {
  const [days, setDays] = useState<number>(7);
  const { from, to } = periodRange(days);
  const { data, isLoading, isError, error, refetch } = useFoodDiary(patientId, from, to);
  if (isError && (error as { code?: string } | null)?.code === "42501") return null;
  return (
    <Card className="mt-6" data-testid="food-diary-card">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Diário alimentar</CardTitle>
        <p className="text-sm text-muted-foreground">O que o paciente comeu: o plano seguido (refeições marcadas) mais o que ele registrou, contra a meta do plano. Só leitura.</p>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Período do diário">
          {PERIODS.map((p) => <Button key={p.days} type="button" size="sm" variant={p.days === days ? "default" : "outline"} aria-pressed={p.days === days} onClick={() => setDays(p.days)}>{p.label}</Button>)}
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? <p className="text-sm text-muted-foreground">Carregando o diário…</p> : null}
        {isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar o diário. <button type="button" className="font-medium underline" onClick={() => refetch()}>Tentar de novo</button></p> : null}
        {data && data.days.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="diary-empty">Nenhum registro nos últimos {days} dias.</p> : null}
        {data && data.days.length > 0 ? (
          <>
            <ul className="space-y-3">{data.days.map((d) => <Day key={d.day} day={d} target={data.target} />)}</ul>
            <p className="mt-3 text-xs text-muted-foreground">{data.notice}</p>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
