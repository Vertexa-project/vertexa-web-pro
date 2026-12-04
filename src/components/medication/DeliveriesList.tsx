// Histórico "Entregas" de um medicamento: data, quantidade, observação, se deu baixa no estoque e quem registrou. Apagar estorna a baixa, se houve.
import { useState } from "react";
import { Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useMedMutations } from "@/hooks/useMedication";
import { dateBR, deliveryText, treatmentError, type MedDelivery } from "@/lib/domain/treatment";

const SHOW = 3;

export function DeliveriesList({ deliveries, patientId, canEdit }: { deliveries: MedDelivery[]; patientId: string; canEdit: boolean }) {
  const m = useMedMutations(patientId);
  const [all, setAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = all ? deliveries : deliveries.slice(0, SHOW);
  return (
    <div className="min-w-0" data-testid="entregas">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Entregas</h4>
      {deliveries.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">Nenhuma entrega registrada.</p> : (
        <ul className="mt-1 divide-y">
          {shown.map((d) => (
            <li key={d.id} className="flex min-w-0 items-start justify-between gap-2 py-1.5 text-sm">
              <div className="min-w-0">
                <p><span className="font-medium">{dateBR(d.delivered_on)}</span> · {deliveryText(d.quantity)}</p>
                <p className="break-words text-xs text-muted-foreground">{d.stock ? "baixa no estoque" : "sem baixa de estoque"}{d.by ? ` · por ${d.by}` : ""}{d.note ? ` · ${d.note}` : ""}</p>
              </div>
              {canEdit ? (
                <Button size="sm" variant="ghost" className="shrink-0 text-muted-foreground hover:text-destructive" aria-label={`Apagar entrega de ${dateBR(d.delivered_on)}`} disabled={m.removeDelivery.isPending}
                  onClick={() => { setError(null); m.removeDelivery.mutateAsync(d.id).catch((e) => setError(treatmentError(e))); }}><Trash2 className="h-4 w-4" aria-hidden /></Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {deliveries.length > SHOW ? <button type="button" className="mt-1 min-h-10 text-xs text-primary-ink underline" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : `Ver todas (${deliveries.length})`}</button> : null}
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
    </div>
  );
}
