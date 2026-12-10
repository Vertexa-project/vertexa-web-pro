// Criar/editar modelo de documento ao paciente (#2570 E7): nome, de quem é e o texto, com botões que inserem os campos que se preenchem sozinhos.
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { NativeSelect } from "@/components/clinical/templates/NativeSelect";
import { Field } from "@/components/fin/FinUi";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSavePdocTemplate } from "@/hooks/usePatientDocs";
import type { PdocScope, PdocTemplateRow } from "@/lib/api/patientDocs";
import { fieldToken, hasStrayBraces, PDOC_FIELDS, pdocErrorMessage } from "@/lib/domain/patientDocs";

export type PdocEditorTarget = { mode: "new" } | { mode: "edit"; row: PdocTemplateRow };
interface Draft { scope: PdocScope; title: string; body: string }
const EMPTY: Draft = { scope: "personal", title: "", body: "" };

export function PatientDocTemplateEditorDialog({ target, canPersonal, canInstitutional, onClose, onSaved }: {
  target: PdocEditorTarget | null; canPersonal: boolean; canInstitutional: boolean; onClose: () => void; onSaved: (text: string) => void;
}) {
  const save = useSavePdocTemplate();
  const [d, setD] = useState<Draft>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!target) return;
    setErrors({}); setServerError(null);
    if (target.mode === "edit") setD({ scope: target.row.scope, title: target.row.title, body: target.row.body });
    else setD({ ...EMPTY, scope: canPersonal ? "personal" : "institutional" });
  }, [target, canPersonal]);

  if (!target) return null;
  const editing = target.mode === "edit";
  const rowId = target.mode === "edit" ? target.row.id : null;
  const readOnly = target.mode === "edit" && (!target.row.can_edit || target.row.archived_at !== null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  function insert(key: string) {
    const el = bodyRef.current; const tok = fieldToken(key);
    const a = el?.selectionStart ?? d.body.length; const b = el?.selectionEnd ?? d.body.length;
    set("body", d.body.slice(0, a) + tok + d.body.slice(b));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(a + tok.length, a + tok.length); });
  }

  function submit() {
    const e: Partial<Record<keyof Draft, string>> = {};
    if (!d.title.trim()) e.title = "Dê um nome ao modelo (até 80 letras).";
    if (d.body.trim().length < 10) e.body = "Escreva o texto do modelo (ao menos 10 letras).";
    else if (hasStrayBraces(d.body)) e.body = "Há chaves {{ }} soltas. Use os botões de campo para inserir corretamente.";
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    setServerError(null);
    save.mutateAsync({ id: rowId, scope: d.scope, title: d.title.trim(), body: d.body.trim() })
      .then(() => { onSaved(editing ? "Modelo salvo." : "Modelo criado."); onClose(); })
      .catch((err) => setServerError(pdocErrorMessage(err)));
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-[calc(100vw-1.5rem)] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{readOnly ? "Modelo de documento" : editing ? "Editar modelo de documento" : "Novo modelo de documento"}</DialogTitle>
          <DialogDescription>{readOnly ? (target.mode === "edit" && target.row.archived_at ? "Modelo arquivado: restaure para editar." : "Modelo da Vertexa: só leitura. Copie para criar o seu.") : "Os campos entre chaves se preenchem sozinhos quando você emite o documento. Você revisa o texto antes de emitir."}</DialogDescription>
        </DialogHeader>
        <form className="contents" noValidate onSubmit={(ev) => { ev.preventDefault(); submit(); }}>
          <DialogBody className="min-w-0 space-y-4">
            <fieldset disabled={readOnly} className="min-w-0 space-y-4 border-0 p-0">
              {!editing && canPersonal && canInstitutional ? (
                <Field label="De quem é o modelo" htmlFor="pd-scope">
                  <NativeSelect id="pd-scope" value={d.scope} onChange={(e) => set("scope", e.target.value as PdocScope)}>
                    <option value="personal">Meu (só eu vejo e uso)</option>
                    <option value="institutional">Da clínica (toda a equipe clínica usa)</option>
                  </NativeSelect>
                </Field>
              ) : null}
              <Field label="Nome do modelo" htmlFor="pd-title" error={errors.title}><Input id="pd-title" value={d.title} maxLength={80} placeholder="ex.: Declaração de comparecimento" onChange={(e) => set("title", e.target.value)} /></Field>
              <Field label="Texto do documento" htmlFor="pd-body" error={errors.body} hint="Escreva como o documento deve sair. Para inserir um dado que muda a cada paciente, toque num campo abaixo.">
                <Textarea id="pd-body" ref={bodyRef} rows={8} value={d.body} maxLength={8000} onChange={(e) => set("body", e.target.value)} />
              </Field>
              {readOnly ? null : (
                <div className="min-w-0 space-y-1.5" role="group" aria-label="Campos que se preenchem sozinhos">
                  <p className="text-sm font-medium">Campos que se preenchem sozinhos</p>
                  <div className="flex flex-wrap gap-1.5">
                    {PDOC_FIELDS.map((f) => (
                      <Button key={f.key} type="button" size="sm" variant="outline" className="h-auto whitespace-normal px-2 py-1 text-left text-xs" onClick={() => insert(f.key)}>{f.label}</Button>
                    ))}
                  </div>
                </div>
              )}
            </fieldset>
            {serverError ? <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{serverError}</p> : null}
          </DialogBody>
          <DialogFooter className="flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>{readOnly ? "Fechar" : "Cancelar"}</Button>
            {readOnly ? null : <Button type="submit" disabled={save.isPending}>{save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Salvar modelo</Button>}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
