// Avisos antes de exportar (kcal fora da faixa, alimento sem medida caseira, rótulo sem valores). Exportar continua possível.
// Avisos do mesmo tipo vêm agrupados ("12 alimentos sem medida caseira", expansível); "dica" não conta como aviso.
import { Lightbulb, TriangleAlert } from "lucide-react";

import type { PlanCheck } from "@/lib/domain/mealShare/checks";

function Line({ c, i }: { c: PlanCheck; i: number }) {
  if (!c.details?.length) return <li className="break-words">{c.texto}</li>;
  return (
    <li className="list-none break-words" data-testid="share-check-group" key={`${c.code}-${i}`}>
      <details>
        <summary className="cursor-pointer">{c.texto}</summary>
        <ul className="mt-1 list-inside list-disc space-y-0.5 pl-3 text-xs">
          {c.details.map((d, k) => (
            <li key={k} className="break-words">
              {d}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

export function ChecksPanel({ checks }: { checks: PlanCheck[] }) {
  const warnings = checks.filter((c) => c.severity !== "dica");
  const tips = checks.filter((c) => c.severity === "dica");
  const tipsBox =
    tips.length > 0 ? (
      <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground" data-testid="share-tips">
        <p className="flex items-center gap-2 font-medium">
          <Lightbulb className="h-3.5 w-3.5" />
          Dica
        </p>
        <ul className="mt-1 space-y-0.5">
          {tips.map((c, i) => (
            <Line key={`${c.code}-${i}`} c={c} i={i} />
          ))}
        </ul>
      </div>
    ) : null;

  if (warnings.length === 0) {
    return (
      <div className="space-y-2">
        <p role="status" className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm" data-testid="share-checks-ok">
          Nenhum aviso. O plano está pronto para exportar.
        </p>
        {tipsBox}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div role="alert" className="rounded-md border border-warning/40 bg-warning/15 px-3 py-2 text-sm" data-testid="share-checks">
        <p className="flex items-center gap-2 font-medium">
          <TriangleAlert className="h-4 w-4" />
          {warnings.length === 1 ? "1 aviso" : `${warnings.length} avisos`} antes de exportar
        </p>
        <ul className="mt-1 list-inside list-disc space-y-0.5">
          {warnings.slice(0, 3).map((c, i) => (
            <Line key={`${c.code}-${c.itemId ?? c.mealId ?? i}`} c={c} i={i} />
          ))}
        </ul>
        {warnings.length > 3 ? (
          <details className="mt-1">
            <summary className="cursor-pointer text-xs font-medium">Ver os outros {warnings.length - 3}</summary>
            <ul className="mt-1 list-inside list-disc space-y-0.5">
              {warnings.slice(3).map((c, i) => (
                <Line key={`${c.code}-${c.itemId ?? c.mealId ?? i}`} c={c} i={i + 3} />
              ))}
            </ul>
          </details>
        ) : null}
        <p className="mt-1 text-xs text-muted-foreground">São avisos: você pode exportar mesmo assim.</p>
      </div>
      {tipsBox}
    </div>
  );
}
