// "Meus alimentos": biblioteca da clínica do profissional, com medida caseira. Entram na conta do plano pelo nome.
import { useEffect, useState } from "react";
import { Loader2, Pencil, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { listMyFoods, removeMyFood, saveMyFood, type MyFood } from "@/lib/api/dietLibrary";

const EMPTY = { name: "", measure: "", measureGrams: "", kcal: "", protein: "", carb: "", fat: "", fiber: "" };
type Form = typeof EMPTY;
const FIELDS: Array<[keyof Form, string]> = [
  ["kcal", "Calorias (kcal)"], ["protein", "Proteína (g)"], ["carb", "Carboidrato (g)"], ["fat", "Gordura (g)"], ["fiber", "Fibra (g, opcional)"],
];
const num = (v: string): number | null => {
  const t = v.trim().replace(",", ".");
  const n = Number(t);
  return t && Number.isFinite(n) && n >= 0 ? n : null;
};
const text = (n: number | null) => (n == null ? "" : String(n).replace(".", ","));
/** "1 colher de sopa (12.5 g)" → "colher de sopa". */
const measureOf = (household: string | null) => /^1\s+(.+?)\s*\(/.exec(household ?? "")?.[1] ?? "";

export function MyFoodsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [foods, setFoods] = useState<MyFood[] | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => listMyFoods().then(setFoods).catch(() => { setFoods([]); setError("Não foi possível carregar seus alimentos."); });
  useEffect(() => { if (open) { setError(null); void load(); } }, [open]);

  async function submit() {
    const [kcal, protein, carb, fat] = [form.kcal, form.protein, form.carb, form.fat].map(num);
    const grams = num(form.measureGrams);
    if (!form.name.trim() || kcal == null || protein == null || carb == null || fat == null) return setError("Informe o nome, calorias, proteína, carboidrato e gordura (por 100 g).");
    if (Boolean(form.measure.trim()) !== Boolean(grams)) return setError("Na medida caseira, informe o nome e o peso.");
    setError(null);
    setBusy(true);
    try {
      await saveMyFood(editing, { name: form.name.trim(), measure: form.measure.trim(), measureGrams: grams, kcal, protein, carb, fat, fiber: num(form.fiber) });
      setForm(EMPTY);
      setEditing(null);
      await load();
    } catch {
      setError("Não foi possível salvar o alimento. Confira os valores.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Meus alimentos</DialogTitle>
          <DialogDescription>Valores por 100 g. Escreva o mesmo nome no plano para entrar na conta.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="mf-name">Nome do alimento</Label>
              <Input id="mf-name" maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="mf-measure">Medida caseira</Label>
                <Input id="mf-measure" placeholder="colher de sopa" maxLength={40} value={form.measure} onChange={(e) => setForm({ ...form, measure: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="mf-grams">Peso da medida (g)</Label>
                <Input id="mf-grams" inputMode="decimal" value={form.measureGrams} onChange={(e) => setForm({ ...form, measureGrams: e.target.value })} />
              </div>
              {FIELDS.map(([k, label]) => (
                <div key={k} className="space-y-1">
                  <Label htmlFor={`mf-${k}`}>{label}</Label>
                  <Input id={`mf-${k}`} inputMode="decimal" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
                </div>
              ))}
            </div>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button className="h-10" onClick={() => void submit()} disabled={busy}>{editing ? "Salvar alteração" : "Cadastrar alimento"}</Button>
              {editing ? <Button variant="outline" className="h-10" onClick={() => { setEditing(null); setForm(EMPTY); }}>Cancelar edição</Button> : null}
            </div>
          </div>
          {foods === null ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Carregando" /> : null}
          {foods?.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum alimento cadastrado.</p> : null}
          <ul className="space-y-2">
            {foods?.map((f) => (
              <li key={f.id} className="flex items-center gap-2 rounded-md border p-2">
                <span className="min-w-0 flex-1 break-words text-sm">
                  <span className="font-medium text-foreground">{f.name}</span>
                  <span className="block text-xs text-muted-foreground">{f.kcal ?? "—"} kcal por 100 g{f.household ? ` · ${f.household}` : ""}</span>
                </span>
                <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0" aria-label={`Editar ${f.name}`} onClick={() => { setEditing(f.id); setForm({ name: f.name, measure: measureOf(f.household), measureGrams: text(f.measureGrams), kcal: text(f.kcal), protein: text(f.protein), carb: text(f.carb), fat: text(f.fat), fiber: text(f.fiber) }); }}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 hover:text-destructive" aria-label={`Excluir ${f.name}`} onClick={() => window.confirm(`Excluir "${f.name}" dos seus alimentos? Os planos já salvos não mudam.`) && void removeMyFood(f.id).then(load).catch(() => setError("Não foi possível excluir."))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
