// "Novo relato ou receita": a equipe anota o que veio da anamnese, de um documento ou de uma receita. Entra como RELATO; só "Conciliar" cria a prescrição.
import { useState } from "react";

import { DialogShell, Field, selectClass } from "./medUi";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useMedMutations } from "@/hooks/useMedication";
import { fieldsToPayload, validateFields, treatmentError, type FieldsForm, type MedKind, type StatementSource } from "@/lib/domain/treatment";

export function FieldsInputs({ idp, f, set }: { idp: string; f: FieldsForm; set: (p: Partial<FieldsForm>) => void }) {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field id={`${idp}-dose`} label="Dose" hint="Deixe vazio se não souber. Não é preenchida sozinha.">
          <Input id={`${idp}-dose`} inputMode="decimal" value={f.dose} onChange={(e) => set({ dose: e.target.value })} placeholder="ex.: 2,5" />
        </Field>
        <Field id={`${idp}-unit`} label="Unidade da dose" hint="mg, ml, UI…">
          <Input id={`${idp}-unit`} value={f.unit} maxLength={20} onChange={(e) => set({ unit: e.target.value })} />
        </Field>
        <Field id={`${idp}-route`} label="Como usa (via)">
          <Input id={`${idp}-route`} value={f.route} maxLength={40} onChange={(e) => set({ route: e.target.value })} placeholder="ex.: injeção sob a pele" />
        </Field>
        <Field id={`${idp}-freq`} label="Com que frequência">
          <Input id={`${idp}-freq`} value={f.frequency} maxLength={80} onChange={(e) => set({ frequency: e.target.value })} placeholder="ex.: 1 vez por semana" />
        </Field>
        <Field id={`${idp}-from`} label="Vale a partir de">
          <Input id={`${idp}-from`} type="date" className="w-full" value={f.validFrom} onChange={(e) => set({ validFrom: e.target.value })} />
        </Field>
        <Field id={`${idp}-to`} label="Vale até">
          <Input id={`${idp}-to`} type="date" className="w-full" value={f.validTo} onChange={(e) => set({ validTo: e.target.value })} />
        </Field>
      </div>
    </>
  );
}

const EMPTY: FieldsForm = { dose: "", unit: "", route: "", frequency: "", validFrom: "", validTo: "" };

export function StatementDialog({ open, onClose, patientId, canMedication, canSupplement }: { open: boolean; onClose: () => void; patientId: string; canMedication: boolean; canSupplement: boolean }) {
  const { addStatement } = useMedMutations(patientId);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<MedKind>("medication");
  const [source, setSource] = useState<Exclude<StatementSource, "patient">>("receita");
  const [f, setF] = useState<FieldsForm>(EMPTY);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    if (name.trim().length === 0) { setError("Escreva o nome do medicamento."); return; }
    const bad = validateFields(f);
    if (bad) { setError(bad); return; }
    setError(null);
    const p = fieldsToPayload(f);
    addStatement.mutateAsync({ patientId, name: name.trim(), kind, dose: p.dose, unit: p.unit, route: p.route, frequency: p.frequency, validFrom: p.valid_from, validTo: p.valid_to, source, note })
      .then(() => { setName(""); setF(EMPTY); setNote(""); onClose(); }).catch((e) => setError(treatmentError(e)));
  };

  return (
    <DialogShell open={open} onClose={onClose} busy={addStatement.isPending} title="Novo relato ou receita" description="Anote o que o paciente usa ou o que a receita pede. Ele só vira prescrição quando você conciliar." error={error} onSave={save} saveLabel="Guardar para conciliar">
      <Field id="st-name" label="Nome">
        <Input id="st-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="ex.: Tirzepatida" />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field id="st-kind" label="Tipo">
          <select id="st-kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value as MedKind)}>
            <option value="medication">Medicamento</option>
            <option value="supplement">Suplemento</option>
          </select>
        </Field>
        <Field id="st-source" label="De onde veio">
          <select id="st-source" className={selectClass} value={source} onChange={(e) => setSource(e.target.value as Exclude<StatementSource, "patient">)}>
            <option value="receita">Receita</option>
            <option value="anamnese">Anamnese</option>
            <option value="documento">Documento</option>
            <option value="profissional">Anotação da equipe</option>
          </select>
        </Field>
      </div>
      <FieldsInputs idp="st" f={f} set={(p) => setF((x) => ({ ...x, ...p }))} />
      <Field id="st-note" label="Observação (opcional)">
        <Textarea id="st-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {(kind === "medication" && !canMedication) || (kind === "supplement" && !canSupplement) ? (
        <p className="text-xs text-muted-foreground">Você pode guardar o relato. Para conciliar, {kind === "medication" ? "é preciso ser médico" : "é preciso ser nutricionista"}.</p>
      ) : null}
    </DialogShell>
  );
}
