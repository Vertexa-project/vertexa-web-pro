// Cadastro de produto pelo rótulo (valores por 100 g ou 100 ml), só da clínica. Entra na base com a fonte "rótulo".
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCreateLabelFood } from "@/hooks/useMealShare";
import type { Food } from "@/lib/domain/mealShare/types";
import { Field, parseDecimal, Select, TextInput } from "./fields";

export function LabelFoodDialog({ open, onOpenChange, clinicId, initialName, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; clinicId: string | null; initialName: string; onCreated: (f: Food) => void }) {
  const create = useCreateLabelFood();
  const [f, setF] = useState({ name: initialName, brand: "", kcal: "", protein: "", carb: "", fat: "", unit: "g" as "g" | "ml", gpu: "", household: "" });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));

  const submit = async () => {
    const kcal = parseDecimal(f.kcal);
    const protein = parseDecimal(f.protein);
    const carb = parseDecimal(f.carb);
    const fat = parseDecimal(f.fat);
    if (!f.name.trim() || kcal == null || protein == null || carb == null || fat == null) return setError("Informe o nome e os quatro valores do rótulo (por 100 g ou 100 ml).");
    if (!clinicId) return setError("Clínica não identificada.");
    setError(null);
    try {
      const food = await create.mutateAsync({ clinicId, name: f.name, brand: f.brand, emoji: null, baseUnit: f.unit, gramsPerUnit: parseDecimal(f.gpu), householdDefault: f.household.trim() || null, kcal, protein, carb, fat });
      onCreated(food);
      onOpenChange(false);
    } catch {
      setError("Não foi possível cadastrar o produto. Confira os valores e tente de novo.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Cadastrar produto pelo rótulo</DialogTitle>
          <DialogDescription>Use os valores da tabela nutricional, por 100 g ou 100 ml. Ficam só na sua clínica.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <Field label="Nome do produto">
            <TextInput value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={120} />
          </Field>
          <Field label="Marca (opcional)">
            <TextInput value={f.brand} onChange={(e) => set("brand", e.target.value)} maxLength={80} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Calorias (kcal)">
              <TextInput inputMode="decimal" value={f.kcal} onChange={(e) => set("kcal", e.target.value)} />
            </Field>
            <Field label="Proteína (g)">
              <TextInput inputMode="decimal" value={f.protein} onChange={(e) => set("protein", e.target.value)} />
            </Field>
            <Field label="Carboidrato (g)">
              <TextInput inputMode="decimal" value={f.carb} onChange={(e) => set("carb", e.target.value)} />
            </Field>
            <Field label="Gordura (g)">
              <TextInput inputMode="decimal" value={f.fat} onChange={(e) => set("fat", e.target.value)} />
            </Field>
            <Field label="Os valores são por">
              <Select value={f.unit} onChange={(e) => set("unit", e.target.value)}>
                <option value="g">100 g</option>
                <option value="ml">100 ml</option>
              </Select>
            </Field>
            <Field label="Peso de 1 unidade (g)">
              <TextInput inputMode="decimal" value={f.gpu} onChange={(e) => set("gpu", e.target.value)} placeholder="opcional" />
            </Field>
          </div>
          <Field label="Medida caseira (opcional)">
            <TextInput value={f.household} onChange={(e) => set("household", e.target.value)} placeholder="1 pote (170 g)" maxLength={120} />
          </Field>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" onClick={submit} disabled={create.isPending}>
            Cadastrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
