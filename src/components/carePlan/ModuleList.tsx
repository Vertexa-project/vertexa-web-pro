// Coluna 1 da revisão do plano: os módulos, o liga e desliga e o que pede atenção em cada um.
import type { Block } from "@/lib/domain/carePlan/model";
import type { ModuleKey } from "@/lib/domain/carePlan/types";

function moduleStatus(b: Block): string {
  if (!b.on) return b.def.mode === "optional" ? "Opcional, desligado" : "Desligado";
  if (b.doseHits.length || b.hiddenHits.length) return "Precisa de ajuste";
  if (b.stale) return "A fonte mudou";
  if (b.lines.length === 0) return "Sem dado";
  return b.edited ? "Editado à mão" : "Da ficha";
}

export function ModuleList({ blocks, onToggle }: { blocks: Block[]; onToggle: (key: ModuleKey, on: boolean) => void }) {
  return (
    <ul className="divide-y rounded-md border" aria-label="Módulos do plano">
      {blocks.map((b) => (
        <li key={b.def.key} className="flex items-start gap-3 p-3">
          <input
            type="checkbox"
            id={`plano-mod-${b.def.key}`}
            className="mt-0.5 h-5 w-5 shrink-0 accent-primary"
            checked={b.on}
            disabled={b.def.mode === "core"}
            onChange={(e) => onToggle(b.def.key, e.target.checked)}
            aria-label={`Incluir o módulo ${b.def.title}`}
          />
          <div className="min-w-0">
            <label htmlFor={`plano-mod-${b.def.key}`} className="block break-words text-sm font-medium">{b.def.title}</label>
            <p className="text-xs text-muted-foreground">{b.def.mode === "core" ? "Sempre no plano. " : ""}{moduleStatus(b)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
