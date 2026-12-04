// Reagendar UMA aplicação. "Mover também as seguintes" só vale se a equipe marcar (confirmação): sem isso as outras datas não mudam.
import { useState } from "react";

import { DialogShell, Field } from "./medUi";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useMedMutations } from "@/hooks/useMedication";
import { addDays, dateBR, treatmentError, type MedApp } from "@/lib/domain/treatment";
import { todayIsoBR } from "@/lib/domain/stockMoves";

export function RescheduleDialog({ app, patientId, followingCount, onClose }: { app: MedApp; patientId: string; followingCount: number; onClose: () => void }) {
  const today = todayIsoBR();
  const { reschedule } = useMedMutations(patientId);
  const [newOn, setNewOn] = useState("");
  const [reason, setReason] = useState("");
  const [follow, setFollow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const delta = newOn ? Math.round((Date.parse(`${newOn}T12:00:00Z`) - Date.parse(`${app.scheduled_on}T12:00:00Z`)) / 86_400_000) : 0;

  const save = () => {
    if (!newOn) { setError("Escolha a nova data."); return; }
    if (newOn < today) { setError("A nova data não pode ser anterior a hoje."); return; }
    if (newOn === app.scheduled_on) { setError("Escolha uma data diferente da atual."); return; }
    setError(null);
    reschedule.mutateAsync({ appId: app.id, newOn, reason: reason.trim(), recalcFollowing: follow }).then(onClose).catch((e) => setError(treatmentError(e)));
  };

  return (
    <DialogShell open onClose={onClose} busy={reschedule.isPending} title={`Reagendar · ${app.item_name}`} description={`Hoje está para ${dateBR(app.scheduled_on)}. A data antiga fica no histórico como reagendada.`} error={error} onSave={save} saveLabel="Reagendar">
      <Field id="rs-on" label="Nova data">
        <Input id="rs-on" type="date" className="w-full" min={addDays(today, 0)} value={newOn} onChange={(e) => setNewOn(e.target.value)} />
      </Field>
      <Field id="rs-reason" label="Motivo (opcional)">
        <Textarea id="rs-reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {followingCount > 0 ? (
        <label className="flex min-w-0 items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
          <span className="min-w-0">Mover também as {followingCount} aplicações seguintes{delta !== 0 ? ` (${delta > 0 ? "+" : ""}${delta} ${Math.abs(delta) === 1 ? "dia" : "dias"})` : ""}. Se não marcar, só esta data muda.</span>
        </label>
      ) : null}
    </DialogShell>
  );
}
