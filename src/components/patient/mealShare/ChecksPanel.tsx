// Avisos antes de exportar (kcal fora da faixa, alimento sem medida caseira, rótulo sem valores). Exportar continua possível.
import { TriangleAlert } from "lucide-react";

import type { PlanCheck } from "@/lib/domain/mealShare/checks";

export function ChecksPanel({ checks }: { checks: PlanCheck[] }) {
  if (checks.length === 0) {
    return (
      <p role="status" className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm" data-testid="share-checks-ok">
        Nenhum aviso. O plano está pronto para exportar.
      </p>
    );
  }
  return (
    <div role="alert" className="rounded-md border border-warning/40 bg-warning/15 px-3 py-2 text-sm" data-testid="share-checks">
      <p className="flex items-center gap-2 font-medium">
        <TriangleAlert className="h-4 w-4" />
        {checks.length === 1 ? "1 aviso" : `${checks.length} avisos`} antes de exportar
      </p>
      <ul className="mt-1 list-inside list-disc space-y-0.5">
        {checks.slice(0, 3).map((c, i) => (
          <li key={`${c.code}-${c.itemId ?? c.mealId ?? i}`} className="break-words">
            {c.texto}
          </li>
        ))}
      </ul>
      {checks.length > 3 ? (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs font-medium">Ver os outros {checks.length - 3}</summary>
          <ul className="mt-1 list-inside list-disc space-y-0.5">
            {checks.slice(3).map((c, i) => (
              <li key={`${c.code}-${c.itemId ?? c.mealId ?? i}`} className="break-words">
                {c.texto}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <p className="mt-1 text-xs text-muted-foreground">São avisos: você pode exportar mesmo assim.</p>
    </div>
  );
}
