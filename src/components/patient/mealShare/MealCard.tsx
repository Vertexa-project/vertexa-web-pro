// Uma refeição do plano: nome, horário, emoji, opções (A, B, C), itens "Em todas" e orientação por refeição.
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { optionTotal, type FoodIndex } from "@/lib/domain/mealShare/calc";
import { addItem, addOption, linkItemToFood, moveOption, removeItem, removeOption, updateItem, updateMeal, updateOption, emptyItem } from "@/lib/domain/mealShare/editPlan";
import { optionEnergy } from "@/lib/domain/mealShare/savedKcal";
import type { SourceMeal } from "@/lib/domain/mealShare/splitPlan";
import type { Food, ShareMeal, SharePlan } from "@/lib/domain/mealShare/types";
import { MAX_OPTIONS } from "@/lib/domain/mealShare/types";
import { fmt0 } from "@/lib/domain/mealShare/view";
import { EmojiPicker } from "./EmojiPicker";
import { Field, TextInput } from "./fields";
import { ItemRow } from "./ItemRow";

export interface MealCardProps {
  meal: ShareMeal;
  first: boolean;
  last: boolean;
  foods: Food[];
  index: FoodIndex;
  /** Refeição do plano de origem: dá as calorias que saem no PDF. */
  source?: SourceMeal;
  update: (fn: (p: SharePlan) => SharePlan) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  onRegisterLabel: (name: string, onCreated: (f: Food) => void) => void;
}

export function MealCard({ meal, first, last, foods, index, source, update, onMove, onRemove, onRegisterLabel }: MealCardProps) {
  const options = [...meal.opcoes].sort((a, b) => a.ordem - b.ordem);

  const itemList = (letra: string | null, items: ShareMeal["itens_comuns"]) => (
    <ul className="space-y-2">
      {items.map((it) => (
        <ItemRow
          key={it.id}
          item={it}
          foods={foods}
          index={index}
          onChange={(patch) => update((p) => updateItem(p, meal.id, letra, it.id, patch))}
          onLink={(f) => update((p) => updateItem(p, meal.id, letra, it.id, linkItemToFood(it, f)))}
          onRemove={() => update((p) => removeItem(p, meal.id, letra, it.id))}
          onRegisterLabel={(name) =>
            onRegisterLabel(name, (f) => update((p) => updateItem(p, meal.id, letra, it.id, linkItemToFood(it, f))))
          }
        />
      ))}
    </ul>
  );

  return (
    <section className="space-y-3 rounded-lg border bg-card p-3 sm:p-4" aria-label={`Refeição ${meal.nome}`} data-testid="share-meal">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_5.5rem] items-end gap-2">
        <EmojiPicker label="Emoji da refeição" value={meal.emoji} onChange={(e) => update((p) => updateMeal(p, meal.id, { emoji: e }))} />
        <Field label="Nome da refeição">
          <TextInput value={meal.nome} maxLength={80} onChange={(e) => update((p) => updateMeal(p, meal.id, { nome: e.target.value }))} />
        </Field>
        <Field label="Horário">
          <TextInput value={meal.horario} maxLength={5} placeholder="07:00" inputMode="numeric" onChange={(e) => update((p) => updateMeal(p, meal.id, { horario: e.target.value }))} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => onMove(-1)} disabled={first} aria-label={`Subir ${meal.nome}`}>
          <ArrowUp className="h-4 w-4" />
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => onMove(1)} disabled={last} aria-label={`Descer ${meal.nome}`}>
          <ArrowDown className="h-4 w-4" />
        </Button>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={Boolean(meal.extra)} onChange={(e) => update((p) => updateMeal(p, meal.id, { extra: e.target.checked }))} className="h-4 w-4" />
          Extra (vai em &quot;Na sua rotina&quot;)
        </label>
        <Button type="button" variant="ghost" size="sm" className="ml-auto text-destructive" onClick={onRemove}>
          <Trash2 className="h-4 w-4" />
          Apagar refeição
        </Button>
      </div>

      {options.map((o, i) => {
        const t = optionTotal(meal, o, index);
        const e = optionEnergy(meal, o, source, index);
        // calorias informadas no plano, diferentes da soma dos alimentos: mostra as duas, com nome
        const differs = e != null && Math.round(e.kcal) !== Math.round(t.macros.kcal);
        return (
          <div key={o.letra} className={`space-y-2 rounded-md border p-3 ${o.incluida ? "" : "opacity-60"}`} data-testid="share-option">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-foreground px-2 py-1 text-xs font-semibold text-background">OPÇÃO {o.letra}</span>
              <span className="text-xs text-muted-foreground">{differs ? `${fmt0(e.kcal)} kcal pelo plano${t.counted > 0 ? ` (os alimentos somam ${fmt0(t.macros.kcal)})` : ""}` : t.counted > 0 ? `${fmt0(t.macros.kcal)} kcal · P ${fmt0(t.macros.protein)} · C ${fmt0(t.macros.carb)} · G ${fmt0(t.macros.fat)}` : "sem valores calculados"}</span>
              <div className="ml-auto flex items-center gap-1">
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => update((p) => moveOption(p, meal.id, o.letra, -1))} disabled={i === 0} aria-label={`Subir opção ${o.letra}`}>
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => update((p) => moveOption(p, meal.id, o.letra, 1))} disabled={i === options.length - 1} aria-label={`Descer opção ${o.letra}`}>
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => update((p) => removeOption(p, meal.id, o.letra))} aria-label={`Apagar opção ${o.letra}`}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={o.incluida} onChange={(e) => update((p) => updateOption(p, meal.id, o.letra, { incluida: e.target.checked }))} className="h-4 w-4" />
              Incluir no PDF
            </label>
            <Field label="Nome da opção">
              <TextInput value={o.nome} maxLength={80} placeholder="Pão com ovos" onChange={(e) => update((p) => updateOption(p, meal.id, o.letra, { nome: e.target.value }))} />
            </Field>
            {itemList(o.letra, o.itens)}
            <Button type="button" variant="outline" size="sm" onClick={() => update((p) => addItem(p, meal.id, o.letra, emptyItem()))}>
              <Plus className="h-4 w-4" />
              Adicionar alimento
            </Button>
            <Field label="Observação da opção (opcional)">
              <TextInput value={o.observacao ?? ""} maxLength={400} onChange={(e) => update((p) => updateOption(p, meal.id, o.letra, { observacao: e.target.value }))} />
            </Field>
          </div>
        );
      })}

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => update((p) => addOption(p, meal.id))} disabled={meal.opcoes.length >= MAX_OPTIONS}>
          <Plus className="h-4 w-4" />
          Adicionar opção
        </Button>
      </div>

      <div className="space-y-2 rounded-md bg-muted/40 p-3">
        <p className="text-sm font-medium">Em todas as opções</p>
        <p className="text-xs text-muted-foreground">Itens que valem para qualquer opção. Já entram na soma de cada uma.</p>
        {itemList(null, meal.itens_comuns)}
        <Button type="button" variant="outline" size="sm" onClick={() => update((p) => addItem(p, meal.id, null, emptyItem()))}>
          <Plus className="h-4 w-4" />
          Adicionar em todas
        </Button>
      </div>
    </section>
  );
}
