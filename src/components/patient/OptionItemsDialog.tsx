import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSaveOptionItems } from "@/hooks/useNutritionSimulation";
import type { OptionItemInput } from "@/lib/api/nutritionSimulator";
import { UNIT_HINT, parseDecimal, type SimOption } from "@/lib/domain/nutritionSimulator";

interface Row { name: string; quantity: string; unit: string; gpu: string; kcal: string; protein: string; carb: string; fat: string; optional: boolean; source: string }
const blank = (): Row => ({ name: "", quantity: "", unit: "g", gpu: "", kcal: "", protein: "", carb: "", fat: "", optional: false, source: "" });
const s = (v: number | null | undefined) => (v == null ? "" : String(v).replace(".", ","));
const fromOption = (o: SimOption): Row[] =>
  o.items.length ? o.items.map((i) => ({ name: i.name, quantity: s(i.quantity), unit: i.unit ?? "", gpu: s(i.grams_per_unit), kcal: s(i.kcal_100g), protein: s(i.protein_100g), carb: s(i.carb_100g), fat: s(i.fat_100g), optional: i.optional, source: i.source ?? "" }))
    : o.text_items.map((t) => ({ ...blank(), name: t }));

interface Props { patientId: string; mealId: string; mealName: string; option: SimOption; open: boolean; onOpenChange: (o: boolean) => void }

const FIELDS: { key: keyof Row; label: string; mode: "decimal" | "text" }[] = [
  { key: "quantity", label: "Quantidade", mode: "decimal" }, { key: "unit", label: "Unidade", mode: "text" }, { key: "gpu", label: "Gramas em 1 unidade", mode: "decimal" },
  { key: "kcal", label: "kcal em 100 g", mode: "decimal" }, { key: "protein", label: "Proteína em 100 g", mode: "decimal" }, { key: "carb", label: "Carboidrato em 100 g", mode: "decimal" }, { key: "fat", label: "Gordura em 100 g", mode: "decimal" },
];

export function OptionItemsDialog({ patientId, mealId, mealName, option, open, onOpenChange }: Props) {
  const [rows, setRows] = useState<Row[]>(() => fromOption(option));
  const [error, setError] = useState<string | null>(null);
  const save = useSaveOptionItems(patientId);
  useEffect(() => { if (open) { setRows(fromOption(option)); setError(null); } }, [open, option]);
  const patch = (i: number, p: Partial<Row>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...p } : x)));

  function submit() {
    const items: OptionItemInput[] = [];
    for (const r of rows.filter((x) => x.name.trim() || x.quantity.trim() || x.kcal.trim())) {
      if (!r.name.trim()) return setError("Dê um nome a cada alimento.");
      const v = { q: parseDecimal(r.quantity), g: parseDecimal(r.gpu), k: parseDecimal(r.kcal), p: parseDecimal(r.protein), c: parseDecimal(r.carb), f: parseDecimal(r.fat) };
      if (Object.values(v).some((x) => Number.isNaN(x))) return setError(`${r.name}: use só números positivos (ex.: 1,5).`);
      if (v.q === 0 || v.g === 0) return setError(`${r.name}: quantidade e gramas não podem ser zero. Deixe em branco se não souber.`);
      if ([v.p, v.c, v.f].some((x) => x != null && x > 100)) return setError(`${r.name}: proteína, carboidrato e gordura são por 100 g e não passam de 100.`);
      items.push({ name: r.name.trim(), quantity: v.q, unit: r.unit.trim() || null, grams_per_unit: v.g, kcal_100g: v.k, protein_100g: v.p, carb_100g: v.c, fat_100g: v.f, optional: r.optional, source: r.source.trim() || null });
    }
    setError(null);
    save.mutate({ mealId, optionIndex: option.index, items }, { onSuccess: () => onOpenChange(false), onError: () => setError("Não foi possível salvar agora. Tente de novo.") });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="break-words">Valores nutricionais · {mealName}, opção {option.index}</DialogTitle>
          <DialogDescription>Informe quanto de cada alimento entra e os valores em 100 g (rótulo ou tabela). Quem fica sem valor aparece como “sem informação nutricional” e não entra no total.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <p className="text-xs text-muted-foreground">{UNIT_HINT}</p>
          {rows.map((r, i) => (
            <fieldset key={i} className="space-y-2 rounded-lg border p-3" data-testid={`opt-row-${i}`}>
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1"><Label htmlFor={`n-${i}`}>Alimento</Label><Input id={`n-${i}`} value={r.name} onChange={(e) => patch(i, { name: e.target.value })} maxLength={120} /></div>
                <Button type="button" variant="ghost" size="icon" aria-label={`Remover ${r.name || "alimento"}`} onClick={() => setRows((x) => x.filter((_, k) => k !== i))}><Trash2 className="h-4 w-4" /></Button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {FIELDS.map((f) => (
                  <div key={f.key} className="min-w-0"><Label htmlFor={`${f.key}-${i}`} className="text-xs">{f.label}</Label>
                    <Input id={`${f.key}-${i}`} inputMode={f.mode === "decimal" ? "decimal" : "text"} value={r[f.key] as string} onChange={(e) => patch(i, { [f.key]: e.target.value } as Partial<Row>)} /></div>
                ))}
                <div className="min-w-0"><Label htmlFor={`src-${i}`} className="text-xs">Origem dos valores</Label><Input id={`src-${i}`} value={r.source} placeholder="rótulo, TACO…" maxLength={80} onChange={(e) => patch(i, { source: e.target.value })} /></div>
              </div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={r.optional} onChange={(e) => patch(i, { optional: e.target.checked })} /> Item opcional (só entra se marcado no simulador)</label>
            </fieldset>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => setRows((r) => [...r, blank()])}><Plus className="h-4 w-4" /> Adicionar alimento</Button>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="button" onClick={submit} disabled={save.isPending}>{save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Salvar valores</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
