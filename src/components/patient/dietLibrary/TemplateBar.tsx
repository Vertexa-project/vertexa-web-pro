// "Usar modelo" e "Salvar como modelo" dentro do editor do plano. O modelo leva só a dieta, nada do paciente.
import { useState } from "react";
import { Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deleteDietTemplate, listDietTemplates, saveDietTemplate, type DietTemplate } from "@/lib/api/dietLibrary";
import type { MealInput } from "@/lib/api/planMutations";

interface Props {
  title: string;
  /** Refeições como seriam gravadas agora (vazio = nada a salvar). */
  meals: () => MealInput[];
  onUse: (t: DietTemplate) => void;
}

export function TemplateBar({ title, meals, onUse }: Props) {
  const [mode, setMode] = useState<"none" | "use" | "save">("none");
  const [list, setList] = useState<DietTemplate[] | null>(null);
  const [name, setName] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const load = () => listDietTemplates().then(setList).catch(() => { setList([]); setMessage("Não foi possível carregar os modelos."); });

  async function save() {
    const current = meals();
    if (!name.trim() || current.length === 0) return setMessage("Dê um nome e escreva ao menos uma refeição.");
    try {
      await saveDietTemplate(name.trim(), title, current);
      setMode("none");
      setMessage("Modelo salvo.");
    } catch {
      setMessage("Não foi possível salvar o modelo.");
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" className="h-10" onClick={() => { setMessage(null); setMode("use"); void load(); }}>Usar modelo</Button>
        <Button variant="outline" className="h-10" onClick={() => { setMessage(null); setName(title); setMode("save"); }}>Salvar como modelo</Button>
      </div>
      {mode === "use" ? (
        <div className="space-y-2 rounded-lg border p-3">
          <p className="text-xs text-muted-foreground">O modelo substitui as refeições que estão aqui. Nada é gravado antes de salvar o plano.</p>
          {list?.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum modelo salvo.</p> : null}
          {list?.map((t) => (
            <div key={t.id} className="flex items-center gap-2">
              <Button variant="ghost" className="h-auto min-h-10 min-w-0 flex-1 justify-start whitespace-normal text-left" onClick={() => { onUse(t); setMode("none"); }}>{t.name}</Button>
              <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 hover:text-destructive" aria-label={`Excluir modelo ${t.name}`} onClick={() => window.confirm(`Excluir o modelo "${t.name}"? Os planos já salvos não mudam.`) && void deleteDietTemplate(t.id).then(load).catch(() => setMessage("Não foi possível excluir."))}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
      ) : null}
      {mode === "save" ? (
        <div className="space-y-2 rounded-lg border p-3">
          <p className="text-xs text-muted-foreground">Confira se as observações das refeições não citam o paciente.</p>
          <div className="flex flex-wrap gap-2">
            <Input className="min-w-0 flex-1" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label="Nome do modelo" placeholder="Nome do modelo" />
            <Button className="h-10" onClick={() => void save()}>Salvar modelo</Button>
          </div>
        </div>
      ) : null}
      {message ? <p role="status" className="text-sm text-muted-foreground">{message}</p> : null}
    </div>
  );
}
