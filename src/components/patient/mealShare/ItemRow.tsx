// Um alimento do plano: nome com busca na base, quantidade, unidade, medida caseira e o valor calculado ao vivo.
import { Trash2 } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useListInView } from "@/hooks/useListInView";
import { calcItem, type FoodIndex } from "@/lib/domain/mealShare/calc";
import { matchFood, searchFoods } from "@/lib/domain/mealShare/foodMatch";
import type { Food, ShareItem } from "@/lib/domain/mealShare/types";
import { fmt0, fmtQty } from "@/lib/domain/mealShare/view";
import { Emoji } from "./Emoji";
import { decimalText, Field, parseDecimal, Select, TextInput } from "./fields";

const SOURCE_LABEL: Record<Food["source"], string> = { TACO: "TACO", rotulo: "rótulo", biblioteca: "sem valores" };

export interface ItemRowProps {
  item: ShareItem;
  foods: Food[];
  index: FoodIndex;
  onChange: (patch: Partial<Omit<ShareItem, "id">>) => void;
  onLink: (food: Food) => void;
  onRemove: () => void;
  onRegisterLabel: (name: string) => void;
}

export function ItemRow({ item, foods, index, onChange, onLink, onRemove, onRegisterLabel }: ItemRowProps) {
  const [focus, setFocus] = useState(false); // busca aberta: Esc fecha; digitar ou tocar no campo reabre
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const openSearch = () => { clearTimeout(closing.current); setFocus(true); };
  useEffect(() => () => clearTimeout(closing.current), []);
  const food = item.alimento_id ? index.get(item.alimento_id) : undefined;
  const results = useMemo(() => (focus && !food ? searchFoods(item.nome, foods, 8) : []), [focus, food, item.nome, foods]);
  const suggestion = useMemo(() => (!food && item.nome.trim() ? matchFood(item.nome, foods) : null), [food, item.nome, foods]);
  const calc = calcItem(item, index);
  const listId = useId();
  const listOpen = focus && !food && item.nome.trim() !== "";
  const listRef = useListInView<HTMLDivElement>(listOpen, results.length);

  return (
    <li className="space-y-2 rounded-md border bg-background p-3" data-testid="share-item">
      <div className="relative">
        <Field label="Alimento">
          <div className="flex items-center gap-2">
            {food?.emoji ? <Emoji value={food.emoji} className="text-lg" /> : null}
            <TextInput
              value={item.nome}
              maxLength={120}
              placeholder="Buscar na base (ex.: arroz cozido)"
              onChange={(e) => { openSearch(); onChange({ nome: e.target.value, ...(food ? { alimento_id: null } : {}) }); }}
              onFocus={openSearch}
              onClick={openSearch}
              onBlur={() => { closing.current = setTimeout(() => setFocus(false), 150); }}
              onKeyDown={(e) => { if (e.key === "Escape") setFocus(false); }}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={listOpen}
              aria-controls={listId}
              aria-label="Nome do alimento"
            />
            <Button type="button" variant="ghost" size="icon" onClick={onRemove} aria-label={`Tirar ${item.nome || "alimento"}`}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </Field>
        {listOpen ? (
          <div ref={listRef} id={listId} role="listbox" aria-label="Alimentos da base" className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-md border bg-popover p-1 shadow-md">
            {results.map((f) => (
              <button key={f.id} type="button" role="option" aria-selected={false} onMouseDown={(e) => e.preventDefault()} onClick={() => onLink(f)} className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-accent">
                <Emoji value={f.emoji ?? ""} />
                <span className="min-w-0 flex-1 break-words">{f.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{SOURCE_LABEL[f.source]}</span>
              </button>
            ))}
            {results.length === 0 ? <p className="px-2 py-2 text-sm text-muted-foreground">Nada na base com esse nome.</p> : null}
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onRegisterLabel(item.nome)} className="w-full rounded px-2 py-2 text-left text-sm font-medium text-primary hover:bg-accent">
              Cadastrar produto pelo rótulo
            </button>
          </div>
        ) : null}
      </div>
      {suggestion && suggestion.status === "suggest" && !focus ? (
        <div className="flex flex-wrap items-center gap-2 rounded bg-warning/15 px-2 py-1 text-xs" data-testid="share-suggestion">
          <span>Confirme o alimento:</span>
          {suggestion.suggestions.slice(0, 3).map((s) => (
            <Button key={s.id} type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onLink(s)}>
              Usar {s.name}
            </Button>
          ))}
        </div>
      ) : null}
      {suggestion && suggestion.status === "linked" && suggestion.food && !focus ? (
        <div className="flex flex-wrap items-center gap-2 rounded bg-muted px-2 py-1 text-xs">
          <span>Está na base:</span>
          <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onLink(suggestion.food as Food)}>
            Usar {suggestion.food.name}
          </Button>
        </div>
      ) : null}
      <div className="grid grid-cols-[5.5rem_5rem_minmax(0,1fr)] gap-2">
        <Field label="Quantidade">
          <TextInput inputMode="decimal" value={decimalText(item.quantidade)} onChange={(e) => onChange({ quantidade: parseDecimal(e.target.value) })} aria-label="Quantidade" />
        </Field>
        <Field label="Unidade">
          <Select value={item.unidade} onChange={(e) => onChange({ unidade: e.target.value as ShareItem["unidade"] })} aria-label="Unidade">
            <option value="g">g</option>
            <option value="ml">ml</option>
            <option value="un">un</option>
          </Select>
        </Field>
        <Field label="Medida caseira">
          <TextInput value={item.medida_caseira} maxLength={120} placeholder="ex.: 1 unidade média" className="placeholder:text-muted-foreground/50 placeholder:italic" onChange={(e) => onChange({ medida_caseira: e.target.value })} aria-label="Medida caseira" />
        </Field>
      </div>
      <p className="text-xs text-muted-foreground" data-testid="share-item-calc">
        {calc.macros
          ? `${calc.grams != null ? `${fmtQty(calc.grams)} ${food?.base_unit ?? "g"} · ` : ""}${fmt0(calc.macros.kcal)} kcal · P ${fmt0(calc.macros.protein)} · C ${fmt0(calc.macros.carb)} · G ${fmt0(calc.macros.fat)}${food ? ` · ${SOURCE_LABEL[food.source]}` : ""}`
          : calc.reason === "sem_conversao"
            ? "Sem peso por unidade: informe em gramas para somar."
            : calc.reason === "sem_valores"
              ? "Produto sem valores nutricionais: mostra só a porção e não soma."
              : "Sem cadastro na base: o PDF mostra só a porção e não soma."}
      </p>
    </li>
  );
}
