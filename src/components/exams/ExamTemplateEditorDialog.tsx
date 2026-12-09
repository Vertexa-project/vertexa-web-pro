// Criar/editar modelo de pedido de exame (#2660 E3): nome, o que solicita, o que avalia, justificativa base, CIDs e orientações.
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { NativeSelect } from "@/components/clinical/templates/NativeSelect";
import { Field } from "@/components/fin/FinUi";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSaveExamTemplate } from "@/hooks/useExamTemplates";
import type { ExamTemplateRow, ExamTemplateScope } from "@/lib/api/examTemplates";
import { cidsToText, examErrorMessage, orientationsToText, parseCidsText, parseOrientationsText } from "@/lib/domain/examRequest";

export type ExamEditorTarget = { mode: "new" } | { mode: "edit"; row: ExamTemplateRow };

interface Draft { scope: ExamTemplateScope; title: string; requests: string; evaluates: string; base: string; cids: string; orientations: string }
const EMPTY: Draft = { scope: "personal", title: "", requests: "", evaluates: "", base: "", cids: "", orientations: "" };

export function ExamTemplateEditorDialog({ target, canPersonal, canInstitutional, onClose, onSaved }: {
  target: ExamEditorTarget | null; canPersonal: boolean; canInstitutional: boolean; onClose: () => void; onSaved: (text: string) => void;
}) {
  const save = useSaveExamTemplate();
  const [d, setD] = useState<Draft>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setErrors({}); setServerError(null);
    if (target.mode === "edit") {
      const r = target.row;
      setD({ scope: r.scope, title: r.title, requests: r.requests, evaluates: r.evaluates ?? "", base: r.base_justification, cids: cidsToText(r.cids), orientations: orientationsToText(r.orientations) });
    } else setD({ ...EMPTY, scope: canPersonal ? "personal" : "institutional" });
  }, [target, canPersonal]);

  if (!target) return null;
  const editing = target.mode === "edit";
  const rowId = target.mode === "edit" ? target.row.id : null;
  const readOnly = target.mode === "edit" && (!target.row.can_edit || target.row.archived_at !== null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  function submit() {
    const e: Partial<Record<keyof Draft, string>> = {};
    if (!d.title.trim()) e.title = "Dê um nome ao exame (até 80 letras).";
    if (!d.requests.trim()) e.requests = "Escreva o que o exame solicita.";
    const cid = parseCidsText(d.cids);
    if (cid.error) e.cids = cid.error;
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    setServerError(null);
    save.mutateAsync({
      id: rowId, scope: d.scope, title: d.title.trim(), requests: d.requests.trim(), evaluates: d.evaluates.trim(), base: d.base.trim(),
      cids: cid.cids, orientations: parseOrientationsText(d.orientations),
    }).then(() => { onSaved(editing ? "Modelo salvo." : "Modelo criado."); onClose(); }).catch((err) => setServerError(examErrorMessage(err)));
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-[calc(100vw-1.5rem)] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{readOnly ? "Modelo de exame" : editing ? "Editar modelo de exame" : "Novo modelo de exame"}</DialogTitle>
          <DialogDescription>{readOnly ? (target.mode === "edit" && target.row.archived_at ? "Modelo arquivado: restaure para editar." : "Modelo da Vertexa: só leitura. Copie para criar o seu.") : "A justificativa base é o ponto de partida: no pedido, a Vertexa reescreve para cada paciente com o que está no atendimento."}</DialogDescription>
        </DialogHeader>
        <form className="contents" noValidate onSubmit={(ev) => { ev.preventDefault(); submit(); }}>
          <DialogBody className="min-w-0 space-y-4">
            <fieldset disabled={readOnly} className="min-w-0 space-y-4 border-0 p-0">
            {!editing && canPersonal && canInstitutional ? (
              <Field label="De quem é o modelo" htmlFor="et-scope">
                <NativeSelect id="et-scope" value={d.scope} onChange={(e) => set("scope", e.target.value as ExamTemplateScope)}>
                  <option value="personal">Meu (só eu vejo e uso)</option>
                  <option value="institutional">Da clínica (toda a equipe clínica usa)</option>
                </NativeSelect>
              </Field>
            ) : null}
            <Field label="Nome do exame" htmlFor="et-title" error={errors.title}><Input id="et-title" value={d.title} maxLength={80} placeholder="ex.: MAPA de 24 horas" onChange={(e) => set("title", e.target.value)} /></Field>
            <Field label="O que o exame solicita" htmlFor="et-requests" error={errors.requests} hint="O texto que vai no pedido, como o serviço vai executar.">
              <Textarea id="et-requests" rows={4} value={d.requests} maxLength={2000} onChange={(e) => set("requests", e.target.value)} />
            </Field>
            <Field label="O que avalia (opcional)" htmlFor="et-evaluates" hint="Em uma frase, para explicar ao paciente.">
              <Input id="et-evaluates" value={d.evaluates} maxLength={300} onChange={(e) => set("evaluates", e.target.value)} />
            </Field>
            <Field label="Justificativa base" htmlFor="et-base" hint="Sem nome nem dado do paciente. Vira o texto de partida de cada pedido.">
              <Textarea id="et-base" rows={5} value={d.base} maxLength={2000} onChange={(e) => set("base", e.target.value)} />
            </Field>
            <Field label="CID-10, um por linha" htmlFor="et-cids" error={errors.cids} hint="Formato: E66.3 — Sobrepeso. Você pode trocar no pedido.">
              <Textarea id="et-cids" rows={3} value={d.cids} onChange={(e) => set("cids", e.target.value)} />
            </Field>
            <Field label="Orientações para realização, uma por linha" htmlFor="et-ori">
              <Textarea id="et-ori" rows={5} value={d.orientations} onChange={(e) => set("orientations", e.target.value)} />
            </Field>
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
