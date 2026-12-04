// Registrar entrega: canetas ou doses entregues ao paciente (data, quantidade inteira, observação) e, se quiser, a baixa da MESMA quantidade num item do estoque.
// Sem item escolhido, só registra. Lote vencido e saldo insuficiente bloqueiam no banco e nada é gravado. Cabe em 390 px sem rolar de lado.
import { useState } from "react";

import { DialogShell, Field, selectClass } from "./medUi";
import { Input } from "@/components/ui/input";
import { useMedMutations, useMedStockOptions } from "@/hooks/useMedication";
import { deliveryText, treatmentError, validateDelivery, type MedItem } from "@/lib/domain/treatment";
import { formatQty, todayIsoBR } from "@/lib/domain/stockMoves";

export function DeliveryDialog({ item, patientId, onClose }: { item: MedItem; patientId: string; onClose: () => void }) {
  const today = todayIsoBR();
  const { deliver } = useMedMutations(patientId);
  const stock = useMedStockOptions(patientId, true);
  const [on, setOn] = useState(today);
  const [qty, setQty] = useState("1");
  const [pick, setPick] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    const bad = validateDelivery({ deliveredOn: on, quantity: qty }, today);
    if (bad) { setError(bad); return; }
    const [itemId, unitId] = pick ? pick.split("|") : [null, null];
    setError(null);
    deliver.mutateAsync({ itemId: item.id, deliveredOn: on, quantity: Number(qty), note: note.trim(), stock: itemId && unitId ? { item_id: itemId, unit_id: unitId } : null }).then(onClose).catch((e) => setError(treatmentError(e)));
  };

  return (
    <DialogShell open onClose={onClose} busy={deliver.isPending} title="Registrar entrega" description={`${item.name}: canetas ou doses entregues ao paciente.`} error={error} onSave={save} saveLabel="Registrar entrega">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field id="dl-on" label="Data da entrega">
          <Input id="dl-on" type="date" className="w-full" max={today} value={on} onChange={(e) => setOn(e.target.value)} />
        </Field>
        <Field id="dl-qty" label="Quantidade (canetas/doses)">
          <Input id="dl-qty" inputMode="numeric" className="w-full" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, "").slice(0, 2))} />
        </Field>
      </div>
      <Field id="dl-stock" label="Dar baixa no estoque (opcional)" hint={pick ? `Baixa ${deliveryText(Number(qty) || 0)} do item escolhido. Lote vencido ou saldo insuficiente bloqueiam e nada é registrado.` : "Sem item escolhido, a entrega só é registrada."}>
        <select id="dl-stock" className={selectClass} value={pick} onChange={(e) => setPick(e.target.value)} disabled={stock.isLoading}>
          <option value="">Sem baixa de estoque (só registrar)</option>
          {(stock.data ?? []).map((o) => <option key={`${o.item_id}|${o.unit_id}`} value={`${o.item_id}|${o.unit_id}`}>{o.item_name} · {o.unit_name} (saldo {formatQty(o.qty_on_hand)})</option>)}
        </select>
        {!stock.isLoading && !stock.isError && (stock.data ?? []).length === 0 ? <p className="text-xs text-muted-foreground">Nenhum medicamento com saldo no Estoque.</p> : null}
        {stock.isError ? <p className="text-xs text-muted-foreground">Não foi possível carregar o estoque. Você ainda pode só registrar.</p> : null}
      </Field>
      <Field id="dl-note" label="Observação (opcional)">
        <Input id="dl-note" className="w-full" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </DialogShell>
  );
}
