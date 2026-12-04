import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useDisciplinesList } from "@/hooks/useDisciplines";
import { useSaveTemplate } from "@/hooks/useClinicalTemplates";
import { templateErrorMessage, type TemplateKind, type TemplateRow, type TemplateScope } from "@/lib/api/clinicalTemplates";
import {
  canReuse,
  type DraftField,
  type DraftSection,
  FIELD_TYPE_LABEL,
  KIND_LABEL,
  MAX_FIELDS,
  MAX_SECTIONS,
  moveItem,
  NATURE_LABEL,
  newField,
  newSection,
  toDraft,
  toSections,
  validateDraft,
} from "@/lib/clinical/templateDraft";
import type { FieldNature, FieldType } from "../../../../supabase/functions/_shared/clinical/template";
import { NativeSelect } from "./NativeSelect";

export type EditorTarget = { mode: "new" } | { mode: "edit"; row: TemplateRow };

interface Props {
  target: EditorTarget | null;
  onClose: () => void;
  canInstitutional: boolean;
  canPersonal: boolean;
  onSaved: (message: string) => void;
}

function FieldEditor({ field, index, count, onChange, onMove, onRemove }: {
  field: DraftField;
  index: number;
  count: number;
  onChange: (patch: Partial<DraftField>) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const reusable = canReuse(field.nature);
  return (
    <div className="space-y-3 rounded-md border bg-muted/20 p-3" data-testid="field-editor">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 basis-48 space-y-1 text-sm font-medium">
          Nome do campo
          <Input value={field.label} maxLength={120} onChange={(e) => onChange({ label: e.target.value })} placeholder="Ex.: Medicações em uso" />
        </label>
        <div className="flex gap-1">
          <Button type="button" variant="outline" size="icon" aria-label="Subir campo" disabled={index === 0} onClick={() => onMove(index - 1)}>
            <ArrowUp className="h-4 w-4" aria-hidden />
          </Button>
          <Button type="button" variant="outline" size="icon" aria-label="Descer campo" disabled={index === count - 1} onClick={() => onMove(index + 1)}>
            <ArrowDown className="h-4 w-4" aria-hidden />
          </Button>
          <Button type="button" variant="outline" size="icon" aria-label="Remover campo" onClick={onRemove}>
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium">
          Tipo de resposta
          <NativeSelect value={field.type} onChange={(e) => onChange({ type: e.target.value as FieldType })}>
            {(Object.keys(FIELD_TYPE_LABEL) as FieldType[]).map((t) => (
              <option key={t} value={t}>
                {FIELD_TYPE_LABEL[t]}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="space-y-1 text-sm font-medium">
          O que este campo registra
          <NativeSelect
            value={field.nature}
            onChange={(e) => {
              const nature = e.target.value as FieldNature;
              onChange({ nature, reuse: canReuse(nature) ? field.reuse : false });
            }}
          >
            {(Object.keys(NATURE_LABEL) as FieldNature[]).map((n) => (
              <option key={n} value={n}>
                {NATURE_LABEL[n]}
              </option>
            ))}
          </NativeSelect>
        </label>
      </div>
      {field.type === "number" ? (
        <label className="block space-y-1 text-sm font-medium sm:max-w-[12rem]">
          Unidade
          <Input value={field.unit} maxLength={12} onChange={(e) => onChange({ unit: e.target.value })} placeholder="Ex.: kg, cm, bpm" />
        </label>
      ) : null}
      {field.type === "choice" ? (
        <label className="block space-y-1 text-sm font-medium">
          Opções (uma por linha)
          <Textarea rows={3} value={field.optionsText} onChange={(e) => onChange({ optionsText: e.target.value })} placeholder={"Presencial\nOnline"} />
        </label>
      ) : null}
      <label className={`flex items-start gap-2 text-sm ${reusable ? "" : "text-muted-foreground"}`}>
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
          checked={reusable && field.reuse}
          disabled={!reusable}
          onChange={(e) => onChange({ reuse: e.target.checked })}
        />
        <span>
          Trazer da última consulta no retorno
          {reusable ? null : <span className="block text-xs">Achado, hipótese e conduta nunca voltam: cada consulta começa em branco.</span>}
        </span>
      </label>
    </div>
  );
}

export function TemplateEditorDialog({ target, onClose, canInstitutional, canPersonal, onSaved }: Props) {
  const disciplines = useDisciplinesList();
  const save = useSaveTemplate();
  const editing = target?.mode === "edit" ? target.row : null;

  const [scope, setScope] = useState<TemplateScope>("personal");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [discipline, setDiscipline] = useState("");
  const [kind, setKind] = useState<TemplateKind>("inicial");
  const [draft, setDraft] = useState<DraftSection[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setError(null);
    if (target.mode === "edit") {
      const r = target.row;
      setScope(r.scope);
      setName(r.name);
      setDescription(r.description ?? "");
      setDiscipline(r.discipline ?? "");
      setKind(r.kind);
      setDraft(toDraft(r.sections));
    } else {
      setScope(canPersonal ? "personal" : "institutional");
      setName("");
      setDescription("");
      setDiscipline("");
      setKind("inicial");
      setDraft([newSection()]);
    }
  }, [target, canPersonal]);

  const problems = useMemo(() => validateDraft(name, draft), [name, draft]);
  const clinical = (disciplines.data ?? []).filter((d) => d.isClinical);

  const patchSection = (si: number, patch: Partial<DraftSection>) => setDraft((d) => d.map((s, i) => (i === si ? { ...s, ...patch } : s)));
  const patchField = (si: number, fi: number, patch: Partial<DraftField>) =>
    setDraft((d) => d.map((s, i) => (i === si ? { ...s, fields: s.fields.map((f, j) => (j === fi ? { ...f, ...patch } : f)) } : s)));

  async function onSave() {
    setError(null);
    if (problems.length > 0) {
      setError(problems[0]);
      return;
    }
    try {
      await save.mutateAsync({
        id: editing?.id ?? null,
        scope,
        name: name.trim(),
        description: description.trim(),
        discipline: discipline || null,
        kind,
        sections: toSections(draft),
      });
      onSaved(editing ? "Modelo salvo. As consultas já feitas continuam como estavam." : "Modelo criado.");
      onClose();
    } catch (e) {
      setError(templateErrorMessage(e));
    }
  }

  return (
    <Dialog open={target !== null} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{editing ? "Editar modelo" : "Novo modelo de prontuário"}</DialogTitle>
          <DialogDescription>
            {editing
              ? `Ao salvar, o modelo passa para a versão ${editing.version + 1}. Prontuários já feitos guardam a versão que usaram e não mudam.`
              : "Monte as seções e os campos que você quer preencher na consulta."}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5">
          {!editing ? (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">De quem é este modelo?</legend>
              <label className={`flex items-start gap-2 text-sm ${canPersonal ? "" : "text-muted-foreground"}`}>
                <input type="radio" className="mt-0.5 h-4 w-4 accent-primary" name="tpl-scope" checked={scope === "personal"} disabled={!canPersonal} onChange={() => setScope("personal")} />
                <span>Meu modelo: só eu vejo e uso.</span>
              </label>
              <label className={`flex items-start gap-2 text-sm ${canInstitutional ? "" : "text-muted-foreground"}`}>
                <input type="radio" className="mt-0.5 h-4 w-4 accent-primary" name="tpl-scope" checked={scope === "institutional"} disabled={!canInstitutional} onChange={() => setScope("institutional")} />
                <span>Modelo da clínica: toda a equipe clínica pode usar{canInstitutional ? "." : " (só administrador ou gestor cria)."}</span>
              </label>
            </fieldset>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-medium sm:col-span-2">
              Nome do modelo
              <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Primeira consulta de emagrecimento" />
            </label>
            <label className="space-y-1 text-sm font-medium">
              Tipo de consulta
              <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as TemplateKind)}>
                {(Object.keys(KIND_LABEL) as TemplateKind[]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="space-y-1 text-sm font-medium">
              Especialidade
              <NativeSelect value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
                <option value="">Todas as especialidades</option>
                {clinical.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.label}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="space-y-1 text-sm font-medium sm:col-span-2">
              Descrição (opcional)
              <Textarea rows={2} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Para que serve este modelo" />
            </label>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Seções e campos</h3>
            {draft.map((s, si) => (
              <div key={s.key} className="space-y-3 rounded-lg border p-3" data-testid="section-editor">
                <div className="flex flex-wrap items-end gap-2">
                  <label className="min-w-0 flex-1 basis-48 space-y-1 text-sm font-medium">
                    Título da seção
                    <Input value={s.title} maxLength={80} onChange={(e) => patchSection(si, { title: e.target.value })} placeholder="Ex.: Histórico" />
                  </label>
                  <div className="flex gap-1">
                    <Button type="button" variant="outline" size="icon" aria-label="Subir seção" disabled={si === 0} onClick={() => setDraft((d) => moveItem(d, si, si - 1))}>
                      <ArrowUp className="h-4 w-4" aria-hidden />
                    </Button>
                    <Button type="button" variant="outline" size="icon" aria-label="Descer seção" disabled={si === draft.length - 1} onClick={() => setDraft((d) => moveItem(d, si, si + 1))}>
                      <ArrowDown className="h-4 w-4" aria-hidden />
                    </Button>
                    <Button type="button" variant="outline" size="icon" aria-label="Remover seção" onClick={() => setDraft((d) => d.filter((_, i) => i !== si))}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  </div>
                </div>
                {s.fields.map((f, fi) => (
                  <FieldEditor
                    key={f.key}
                    field={f}
                    index={fi}
                    count={s.fields.length}
                    onChange={(patch) => patchField(si, fi, patch)}
                    onMove={(to) => patchSection(si, { fields: moveItem(s.fields, fi, to) })}
                    onRemove={() => patchSection(si, { fields: s.fields.filter((_, j) => j !== fi) })}
                  />
                ))}
                <Button type="button" variant="outline" size="sm" disabled={s.fields.length >= MAX_FIELDS} onClick={() => patchSection(si, { fields: [...s.fields, newField()] })}>
                  <Plus className="h-4 w-4" aria-hidden /> Adicionar campo
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" disabled={draft.length >= MAX_SECTIONS} onClick={() => setDraft((d) => [...d, newSection()])}>
              <Plus className="h-4 w-4" aria-hidden /> Adicionar seção
            </Button>
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => void onSave()} disabled={save.isPending}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Salvar modelo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
