// Confirmar aplicação REALIZADA: data real, dose, unidade e responsável escritos por você (nada é preenchido sozinho).
// Na clínica, pode dar baixa do estoque com item, lote e quantidade; lote vencido não pode ser escolhido; a baixa pede autorização e fica auditada.
import { useState } from "react";

import { DialogShell, Field, selectClass } from "./medUi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useMedMutations, useMedStockLots, useMedStockOptions } from "@/hooks/useMedication";
import { dateBR, formatDose, parseNumber, PLACE_LABEL, treatmentError, validateConfirm, type ConfirmForm, type MedApp, type MedPlace } from "@/lib/domain/treatment";
import { formatQty, todayIsoBR } from "@/lib/domain/stockMoves";

export function ConfirmApplicationDialog({ app, patientId, prescribed, onClose }: { app: MedApp; patientId: string; prescribed: { dose: number | null; unit: string | null } | null; onClose: () => void }) {
  const today = todayIsoBR();
  const { confirm } = useMedMutations(patientId);
  const [f, setF] = useState<ConfirmForm>({ doneOn: app.report?.status === "pending" && app.report.on ? app.report.on : app.scheduled_on <= today ? app.scheduled_on : today, dose: "", unit: "", place: app.place,
    stockOn: false, stockAuthorized: false, lotId: "", qty: "1", stockPick: "" });
  const [by, setBy] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<ConfirmForm>) => setF((x) => ({ ...x, ...p }));
  const stock = useMedStockOptions(patientId, f.stockOn);
  const [itemId, unitId] = f.stockPick ? f.stockPick.split("|") : [null, null];
  const lots = useMedStockLots(patientId, itemId, unitId);
  const lot = (lots.data ?? []).find((l) => l.lot_id === f.lotId);

  const save = () => {
    const bad = validateConfirm(f, today);
    if (bad) { setError(bad); return; }
    if (lot?.expired) { setError("Esse lote está vencido. Escolha outro lote."); return; }
    setError(null);
    confirm.mutateAsync({ appId: app.id, doneOn: f.doneOn, dose: parseNumber(f.dose) as number, unit: f.unit.trim(), place: f.place, performedBy: by.trim(), note: note.trim(),
      stock: f.stockOn ? { item_id: itemId as string, unit_id: unitId as string, lot_id: f.lotId, qty: parseNumber(f.qty) as number, authorized: true } : null }).then(onClose).catch((e) => setError(treatmentError(e)));
  };

  return (
    <DialogShell open onClose={onClose} busy={confirm.isPending} title={`Confirmar aplicação · ${app.item_name}`}
      description={`Prevista para ${dateBR(app.scheduled_on)}.${app.report?.status === "pending" ? " O paciente informou que aplicou; só vale como realizada depois da sua confirmação." : ""}`} error={error} onSave={save} saveLabel="Confirmar aplicação">
      {app.pending_exams > 0 ? (
        <p className="rounded-md bg-warning/15 p-2 text-sm" role="status">Aviso: {app.pending_exams === 1 ? "há 1 exame pendente" : `há ${app.pending_exams} exames pendentes`} ligado(s) a esta aplicação ({app.exams.filter((e) => e.status === "pending").map((e) => e.name).join(", ")}). É só um aviso: a decisão é sua.</p>
      ) : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field id="cf-on" label="Data em que foi aplicada">
          <Input id="cf-on" type="date" className="w-full" max={today} value={f.doneOn} onChange={(e) => set({ doneOn: e.target.value })} />
        </Field>
        <Field id="cf-place" label="Onde foi aplicada">
          <select id="cf-place" className={selectClass} value={f.place} onChange={(e) => set({ place: e.target.value as MedPlace, stockOn: e.target.value === "clinic" ? f.stockOn : false })}>
            <option value="clinic">{PLACE_LABEL.clinic}</option>
            <option value="home">{PLACE_LABEL.home}</option>
          </select>
        </Field>
        <Field id="cf-dose" label="Dose aplicada" hint="Escreva a dose. Ela não é preenchida sozinha.">
          <Input id="cf-dose" inputMode="decimal" value={f.dose} onChange={(e) => set({ dose: e.target.value })} placeholder="ex.: 2,5" />
        </Field>
        <Field id="cf-unit" label="Unidade da dose">
          <Input id="cf-unit" value={f.unit} maxLength={20} onChange={(e) => set({ unit: e.target.value })} placeholder="mg, ml, UI…" />
        </Field>
      </div>
      {prescribed && prescribed.dose != null && prescribed.unit ? (
        <Button type="button" variant="outline" size="sm" onClick={() => set({ dose: String(prescribed.dose).replace(".", ","), unit: prescribed.unit as string })}>
          Usar a dose da receita ({formatDose(prescribed.dose, prescribed.unit)})
        </Button>
      ) : null}
      <Field id="cf-by" label="Quem aplicou (opcional)" hint="Se ficar vazio, vale o seu nome.">
        <Input id="cf-by" value={by} maxLength={120} onChange={(e) => setBy(e.target.value)} />
      </Field>
      <Field id="cf-note" label="Observação (opcional)">
        <Textarea id="cf-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {f.place === "clinic" ? (
        <fieldset className="min-w-0 space-y-3 rounded-md border p-3">
          <label className="flex min-h-10 items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="h-4 w-4" checked={f.stockOn} onChange={(e) => set({ stockOn: e.target.checked, stockAuthorized: false, lotId: "", stockPick: "" })} />
            Dar baixa no estoque desta aplicação
          </label>
          {f.stockOn ? (
            <>
              <Field id="cf-item" label="Item do estoque">
                <select id="cf-item" className={selectClass} value={f.stockPick} onChange={(e) => set({ stockPick: e.target.value, lotId: "" })} disabled={stock.isLoading}>
                  <option value="">Escolha…</option>
                  {(stock.data ?? []).map((o) => <option key={`${o.item_id}|${o.unit_id}`} value={`${o.item_id}|${o.unit_id}`}>{o.item_name} · {o.unit_name} (saldo {formatQty(o.qty_on_hand)})</option>)}
                </select>
                {!stock.isLoading && (stock.data ?? []).length === 0 ? <p className="text-xs text-muted-foreground">Nenhum medicamento com saldo no Estoque.</p> : null}
              </Field>
              <Field id="cf-lot" label="Lote usado" hint="Lote vencido não pode ser usado.">
                <select id="cf-lot" className={selectClass} value={f.lotId} onChange={(e) => set({ lotId: e.target.value })} disabled={!f.stockPick || lots.isLoading}>
                  <option value="">Escolha…</option>
                  {(lots.data ?? []).map((l) => <option key={l.lot_id} value={l.lot_id} disabled={l.expired}>{l.lot_code} · vence {dateBR(l.expiry_date)}{l.expired ? " (VENCIDO)" : ""} · saldo {formatQty(l.qty_on_hand)}</option>)}
                </select>
              </Field>
              <Field id="cf-qty" label="Quantidade usada">
                <Input id="cf-qty" inputMode="decimal" value={f.qty} onChange={(e) => set({ qty: e.target.value })} />
              </Field>
              <label className="flex min-w-0 items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={f.stockAuthorized} onChange={(e) => set({ stockAuthorized: e.target.checked })} />
                <span className="min-w-0">Autorizo a baixa deste lote e desta quantidade. Fica registrada com o meu nome.</span>
              </label>
            </>
          ) : <p className="text-xs text-muted-foreground">Sem baixa, a aplicação só é registrada. Aplicação prevista ou lembrete nunca dão baixa.</p>}
        </fieldset>
      ) : null}
    </DialogShell>
  );
}
