// Pedidos anteriores por data (#3428 C09), com «Repetir», e o aviso de exame pedido há pouco (só avisa).
import { History, Repeat } from "lucide-react";

import { Button } from "@/components/ui/button";
import { dayBR, orderNames, type PastOrder } from "@/lib/domain/examHistory";

export function ExamRecentWarnings({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  return (
    <div role="status" aria-label="Pedidos há pouco" className="rounded-md border border-warning/40 bg-warning/15 px-3 py-2 text-xs text-warning-foreground dark:text-warning">
      <p className="font-medium">Pedido há pouco (é só um aviso):</p>
      <ul className="list-disc pl-5">{warnings.map((w) => <li key={w} className="break-words">{w}</li>)}</ul>
    </div>
  );
}

export function ExamHistory({ orders, onRepeat }: { orders: PastOrder[]; onRepeat: (o: PastOrder) => void }) {
  if (!orders.length) return null;
  return (
    <details className="min-w-0 rounded-md border px-3">
      <summary className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium"><History className="h-4 w-4" aria-hidden /> Pedidos anteriores ({orders.length})</summary>
      <ul aria-label="Pedidos anteriores" className="divide-y pb-1">
        {orders.map((o) => (
          <li key={o.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0 flex-1 basis-48 break-words"><strong>{dayBR(o.date)}</strong><span className="block text-xs text-muted-foreground">{orderNames(o).join(", ")}</span></span>
            <Button type="button" variant="outline" className="min-h-10" aria-label={`Repetir pedido de ${dayBR(o.date)}`} onClick={() => onRepeat(o)}><Repeat className="h-4 w-4" aria-hidden /> Repetir</Button>
          </li>
        ))}
      </ul>
    </details>
  );
}
