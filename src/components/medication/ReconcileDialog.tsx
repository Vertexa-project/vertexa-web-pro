// "Conciliar": a equipe confere o relato e decide manter, começar, alterar, suspender ou descartar. Nova receita do mesmo medicamento vira NOVA VERSÃO (não duplica).
import { useState } from "react";

import { FieldsInputs } from "./StatementDialog";
import { DialogShell, Field } from "./medUi";
import { Textarea } from "@/components/ui/textarea";
import { useMedMutations } from "@/hooks/useMedication";
import { ACTION_LABEL, dateBR, fieldsFrom, fieldsToPayload, KIND_LABEL, SOURCE_LABEL, treatmentError, validateFields, versionText, type FieldsForm, type MedItem, type MedStatement, type ReconcileAction } from "@/lib/domain/treatment";

export function ReconcileDialog({ statement, item, patientId, canPrescribe, onClose }: { statement: MedStatement; item: MedItem | null; patientId: string; canPrescribe: boolean; onClose: () => void }) {
  const { reconcile } = useMedMutations(patientId);
  const exists = item !== null && item.status !== "ended";
  const actions: ReconcileAction[] = !exists ? ["start", "discard"] : item.status === "active" ? ["keep", "change", "suspend", "discard"] : ["change", "discard"];
  const [action, setAction] = useState<ReconcileAction>(actions[0]);
  const [f, setF] = useState<FieldsForm>(fieldsFrom(statement));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const needsFields = action === "start" || action === "change";
  const needsPrescriber = action !== "keep" && action !== "discard";

  const save = () => {
    if (needsFields) { const bad = validateFields(f); if (bad) { setError(bad); return; } }
    if (action === "suspend" && note.trim().length < 3) { setError("Escreva o motivo da suspensão (pelo menos 3 letras)."); return; }
    setError(null);
    reconcile.mutateAsync({ statementId: statement.id, action, fields: needsFields ? fieldsToPayload(f) : null, note: note.trim() }).then(onClose).catch((e) => setError(treatmentError(e)));
  };

  return (
    <DialogShell open onClose={onClose} busy={reconcile.isPending} title={`Conciliar ${statement.name}`} description={`${KIND_LABEL[statement.kind]} · ${SOURCE_LABEL[statement.source]} em ${dateBR(statement.created_at)}`}
      error={error} onSave={save} saveLabel={ACTION_LABEL[action]} saveDisabled={needsPrescriber && !canPrescribe}>
      <div className="min-w-0 rounded-md bg-muted/50 p-3 text-sm">
        <p className="font-medium">O que foi relatado</p>
        <p className="break-words text-muted-foreground">{versionText(statement)}</p>
        {item?.current ? <p className="mt-1 break-words text-xs text-muted-foreground">Receita atual (versão {item.current.version}): {versionText(item.current)}</p> : null}
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">O que fazer</legend>
        {actions.map((a) => (
          <label key={a} className="flex min-h-10 items-center gap-2 text-sm">
            <input type="radio" name="reconcile-action" value={a} checked={action === a} onChange={() => setAction(a)} className="h-4 w-4" />
            {ACTION_LABEL[a]}
          </label>
        ))}
      </fieldset>
      {needsFields ? <FieldsInputs idp="rc" f={f} set={(p) => setF((x) => ({ ...x, ...p }))} /> : null}
      <Field id="rc-note" label={action === "suspend" ? "Motivo da suspensão" : "Observação (opcional)"}>
        <Textarea id="rc-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {needsPrescriber && !canPrescribe ? <p className="text-xs text-muted-foreground">{statement.kind === "medication" ? "Só quem é médico prescreve medicamento." : "Só nutricionista prescreve suplemento."} Você pode manter ou descartar o relato.</p> : null}
    </DialogShell>
  );
}
