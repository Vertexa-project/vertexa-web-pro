import { useId, useState } from "react";
import { Calculator, Info, Pencil, Target } from "lucide-react";

import { NutritionTargetsDialog } from "./NutritionTargetsDialog";
import { OptionItemsDialog } from "./OptionItemsDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useNutritionSimulation } from "@/hooks/useNutritionSimulation";
import {
  EMPTY_SELECTION, ESTIMATE_BADGE, MARGIN_SOURCE_TEXT, NOT_INCLUDED, REASON_TEXT, gramsText, kcalText, macroDiffText, missingText, optionKcalText, parseDecimal, rangeText, targetMessage,
  withOptional, withOption, type NutritionSimulation, type SimMeal, type SimSelection,
} from "@/lib/domain/nutritionSimulator";

const WRAP = "[overflow-wrap:anywhere]";

function Summary({ sim }: { sim: NutritionSimulation }) {
  const t = sim.total!; const v = sim.vs_target!; const tg = sim.target!;
  const rows = [
    { label: "Proteína", value: t.protein_g, target: tg.protein_g, diff: v.protein_g_diff }, { label: "Carboidrato", value: t.carb_g, target: tg.carb_g, diff: v.carb_g_diff }, { label: "Gordura", value: t.fat_g, target: tg.fat_g, diff: v.fat_g_diff },
  ];
  const missing = missingText(t);
  const declared = (sim.meals ?? []).filter((m) => m.options.some((o) => o.index === m.selected && o.declared_kcal != null)).map((m) => m.name ?? "Refeição");
  return (
    <section aria-label="Total do dia" className="rounded-lg border bg-muted/40 p-4" data-testid="sim-summary">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-2xl font-semibold text-foreground" data-testid="sim-total-kcal">{kcalText(t.kcal)}</p>
        <span className="rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary" data-testid="sim-estimated">{ESTIMATE_BADGE}</span>
      </div>
      <p className="mt-1 text-sm text-muted-foreground" data-testid="sim-margin">
        {t.kcal_with_margin != null ? `Com a margem de preparo de ${sim.margin!.kcal} kcal: até ≈ ${Math.round(t.kcal_with_margin).toLocaleString("pt-BR")} kcal. ` : ""}
        <span className="text-xs">({MARGIN_SOURCE_TEXT[sim.margin!.source]})</span>
      </p>
      <ul className="mt-3 grid grid-cols-1 gap-1 text-sm sm:grid-cols-3">
        {rows.map((r) => (
          <li key={r.label} data-testid={`sim-${r.label}`}><span className="font-medium text-foreground">{r.label}:</span> {gramsText(r.value)}
            {tg && r.target != null ? <span className="block text-xs text-muted-foreground">meta {r.target} g{macroDiffText(r.diff) ? ` · ${macroDiffText(r.diff)}` : ""}</span> : null}</li>
        ))}
      </ul>
      <p className="mt-3 flex items-start gap-2 text-sm" data-testid="sim-target-message"><Target className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /><span className={WRAP}>{targetMessage(sim)}</span></p>
      {declared.length ? <p className={`mt-2 text-sm text-muted-foreground ${WRAP}`} data-testid="sim-declared">Este total soma só os alimentos. O do plano, acima, usa as calorias informadas em: {declared.join(", ")}. Por isso os dois podem ser diferentes.</p> : null}
      {missing ? <p role="status" className={`mt-2 flex items-start gap-2 text-sm text-warning-foreground dark:text-warning ${WRAP}`} data-testid="sim-missing"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{missing}</p> : null}
    </section>
  );
}

function Meal({ meal, sel, onPick, onOptional, canEdit, onEdit }: { meal: SimMeal; sel: SimSelection; onPick: (i: number) => void; onOptional: (id: string, on: boolean) => void; canEdit: boolean; onEdit: (i: number) => void }) {
  const name = useId();
  const current = meal.options.find((o) => o.index === meal.selected);
  const range = rangeText(meal.range_kcal);
  return (
    <fieldset className="min-w-0 rounded-lg border p-3" data-testid={`sim-meal-${meal.meal_id}`}>
      <legend className="px-1 text-sm font-semibold text-foreground">{meal.time ? `${meal.time} · ` : ""}{meal.name ?? "Refeição"}</legend>
      {range ? <p className="mb-1 text-xs text-muted-foreground" data-testid="sim-range">Entre as opções: {range}</p> : null}
      <div className="space-y-1">
        {meal.options.map((o) => (
          <label key={o.index} className={`flex min-h-11 cursor-pointer items-start gap-2 rounded-md border p-2 text-sm ${o.index === meal.selected ? "border-primary bg-primary/5" : ""}`}>
            <input type="radio" name={name} className="mt-1 h-4 w-4 shrink-0" checked={o.index === meal.selected} onChange={() => onPick(o.index)} />
            <span className="min-w-0"><span className="font-medium text-foreground">Opção {o.index}</span> <span className="text-muted-foreground">· {optionKcalText(o)}</span>
              <span className={`block text-xs text-muted-foreground ${WRAP}`}>{(o.items.length ? o.items.map((i) => i.name) : o.text_items).join("; ")}</span></span>
          </label>
        ))}
        {meal.can_skip ? (
          <label className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-md border p-2 text-sm ${meal.selected === 0 ? "border-primary bg-primary/5" : ""}`}>
            <input type="radio" name={name} className="h-4 w-4 shrink-0" checked={meal.selected === 0} onChange={() => onPick(0)} /> {NOT_INCLUDED}
          </label>
        ) : null}
      </div>
      {current ? (
        <div className="mt-2" data-testid={`sim-items-${meal.meal_id}`}>
          {current.items.length === 0 ? <p className="text-xs text-muted-foreground">Sem informação nutricional nesta opção: ela fica fora do total.</p> : (
            <ul className="space-y-1 text-xs">
              {current.items.map((i) => (
                <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-x-2" data-testid={`sim-item-${i.name}`}>
                  <span className={`min-w-0 ${WRAP}`}>
                    {i.optional ? <input type="checkbox" className="mr-1 align-middle" aria-label={`Incluir ${i.name}`} checked={sel.optional.includes(i.id)} onChange={(e) => onOptional(i.id, e.target.checked)} /> : null}
                    {i.name}{i.quantity != null ? ` · ${String(i.quantity).replace(".", ",")} ${i.unit ?? ""}` : ""}{i.optional ? " (opcional)" : ""}
                  </span>
                  {i.optional && !sel.optional.includes(i.id) ? <span className="text-muted-foreground">não incluído</span>
                    : i.counted ? <span className="font-medium text-foreground">{kcalText(i.kcal)}</span> : <span className="text-warning-foreground dark:text-warning">{REASON_TEXT[i.reason!]}</span>}
                </li>
              ))}
            </ul>
          )}
          {current.declared_kcal != null ? <p className="mt-1 text-xs text-muted-foreground">Informado no plano: {current.declared_kcal} kcal (não entra na conta).</p> : null}
        </div>
      ) : null}
      {canEdit ? <div className="mt-2 flex flex-wrap gap-2">{meal.options.map((o) => <Button key={o.index} type="button" variant="outline" size="sm" onClick={() => onEdit(o.index)}><Pencil className="h-3.5 w-3.5" /> Valores da opção {o.index}</Button>)}</div> : null}
    </fieldset>
  );
}

export function NutritionSimulatorCard({ patientId, planId, canEdit }: { patientId: string; planId: string; canEdit: boolean }) {
  const [sel, setSel] = useState<SimSelection>(EMPTY_SELECTION);
  const [marginRaw, setMarginRaw] = useState("");
  const [targets, setTargets] = useState(false);
  const [editing, setEditing] = useState<{ meal: SimMeal; index: number } | null>(null);
  const parsed = parseDecimal(marginRaw);
  const margin = parsed != null && !Number.isNaN(parsed) && parsed <= 1000 ? parsed : null;
  const { data, isError, isLoading, refetch } = useNutritionSimulation(patientId, planId, sel, margin);
  const marginId = useId();

  return (
    <Card data-testid="nutrition-simulator">
      <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><Calculator className="h-4 w-4" aria-hidden /> Simulador do dia</CardTitle>
        <p className="text-sm text-muted-foreground">Escolha uma opção por refeição e veja o total estimado do dia. Simular não muda o plano.</p></CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? <p className="text-sm text-muted-foreground">Calculando…</p> : null}
        {isError ? <p role="alert" className="text-sm text-destructive">Não foi possível calcular agora. <button type="button" className="underline" onClick={() => refetch()}>Tentar de novo</button></p> : null}
        {data && data.has_plan && data.total && data.vs_target && data.meals ? (
          <>
            <Summary sim={data} />
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-full max-w-[14rem]"><Label htmlFor={marginId} className="text-xs">Margem de preparo desta simulação (kcal)</Label>
                <Input id={marginId} inputMode="decimal" placeholder={String(data.margin!.kcal)} value={marginRaw} onChange={(e) => setMarginRaw(e.target.value)} aria-invalid={parsed != null && Number.isNaN(parsed)} /></div>
              {canEdit ? <Button type="button" variant="outline" size="sm" onClick={() => setTargets(true)}><Target className="h-4 w-4" /> Meta e margem do plano</Button> : null}
            </div>
            <div className="space-y-3">
              {data.meals.map((m) => (
                <Meal key={m.meal_id} meal={m} sel={sel} canEdit={canEdit} onPick={(i) => setSel((s) => withOption(s, m.meal_id, i))} onOptional={(id, on) => setSel((s) => withOptional(s, id, on))} onEdit={(i) => setEditing({ meal: m, index: i })} />
              ))}
            </div>
            <p className="text-xs text-muted-foreground" data-testid="sim-notice">{data.notice}</p>
            {canEdit ? <NutritionTargetsDialog patientId={patientId} sim={data} open={targets} onOpenChange={setTargets} /> : null}
            {editing ? <OptionItemsDialog patientId={patientId} mealId={editing.meal.meal_id} mealName={editing.meal.name ?? "Refeição"} option={editing.meal.options.find((o) => o.index === editing.index)!} open onOpenChange={(o) => { if (!o) setEditing(null); }} /> : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
