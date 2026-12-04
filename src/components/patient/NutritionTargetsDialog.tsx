import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSaveTargets } from "@/hooks/useNutritionSimulation";
import { parseDecimal, type NutritionSimulation } from "@/lib/domain/nutritionSimulator";

const s = (v: number | null | undefined) => (v == null ? "" : String(v).replace(".", ","));
const KEYS = [
  { key: "kcal", label: "Meta de calorias (kcal por dia)" }, { key: "protein", label: "Proteína (g por dia)" }, { key: "carb", label: "Carboidrato (g por dia)" },
  { key: "fat", label: "Gordura (g por dia)" }, { key: "margin", label: "Margem de preparo (kcal por dia)" },
] as const;
type K = (typeof KEYS)[number]["key"];

export function NutritionTargetsDialog({ patientId, sim, open, onOpenChange }: { patientId: string; sim: NutritionSimulation; open: boolean; onOpenChange: (o: boolean) => void }) {
  const init = (): Record<K, string> => ({ kcal: s(sim.target?.kcal), protein: s(sim.target?.protein_g), carb: s(sim.target?.carb_g), fat: s(sim.target?.fat_g), margin: sim.margin?.source === "plano" ? s(sim.margin.kcal) : "" });
  const [v, setV] = useState<Record<K, string>>(init);
  const [error, setError] = useState<string | null>(null);
  const save = useSaveTargets(patientId);
  useEffect(() => { if (open) { setV(init()); setError(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  function submit() {
    const n = Object.fromEntries(KEYS.map((k) => [k.key, parseDecimal(v[k.key])])) as Record<K, number | null>;
    if (Object.values(n).some((x) => Number.isNaN(x))) return setError("Use só números positivos (ex.: 1850 ou 62,5).");
    if (n.kcal === 0) return setError("A meta de calorias precisa ser maior que zero. Deixe em branco para não ter meta.");
    save.mutate(n, { onSuccess: () => onOpenChange(false), onError: () => setError("Não foi possível salvar agora. Confira os valores e tente de novo.") });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Meta e margem do plano</DialogTitle>
          <DialogDescription>A margem de preparo cobre óleo, temperos e sobras e fica separada do total. Em branco, vale a margem padrão de 100 kcal.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {KEYS.map((k) => (
            <div key={k.key}><Label htmlFor={`t-${k.key}`}>{k.label}</Label><Input id={`t-${k.key}`} inputMode="decimal" value={v[k.key]} onChange={(e) => setV((x) => ({ ...x, [k.key]: e.target.value }))} /></div>
          ))}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="button" onClick={submit} disabled={save.isPending}>{save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
