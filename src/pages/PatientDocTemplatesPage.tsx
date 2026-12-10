// Configurações › Modelos de documento ao paciente (#2570 E7): criar, ver, editar, copiar, arquivar (com confirmação) e restaurar; dados do cabeçalho.
import { useState } from "react";
import { Loader2, Plus, Search, ShieldAlert } from "lucide-react";

import { DocProfileCard } from "@/components/patientDocs/DocProfileCard";
import { PatientDocTemplateCard } from "@/components/patientDocs/PatientDocTemplateCard";
import { PatientDocTemplateEditorDialog, type PdocEditorTarget } from "@/components/patientDocs/PatientDocTemplateEditorDialog";
import { PageHeader } from "@/components/PageHeader";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useArchivePdocTemplate, useDuplicatePdocTemplate, usePdocTemplates } from "@/hooks/usePatientDocs";
import { useTemplatesAccess } from "@/hooks/useTemplatesAccess";
import type { PdocOrigin, PdocScope, PdocTemplateRow } from "@/lib/api/patientDocs";
import { matchesTemplateSearch, pdocErrorMessage } from "@/lib/domain/patientDocs";

const TITLE = "Modelos de documento ao paciente";
const GROUPS: { origin: PdocOrigin; title: string; hint: string }[] = [
  { origin: "pessoal", title: "Meus modelos", hint: "Só você vê e usa." },
  { origin: "clinica", title: "Modelos da clínica", hint: "Toda a equipe clínica pode usar." },
  { origin: "plataforma", title: "Modelos da Vertexa", hint: "Prontos para usar. Não mudam: copie para adaptar ao seu jeito." },
];

export function PatientDocTemplatesPage() {
  const access = useTemplatesAccess();
  const [showArchived, setShowArchived] = useState(false);
  const [q, setQ] = useState("");
  const list = usePdocTemplates(showArchived, access.canOpen);
  const duplicate = useDuplicatePdocTemplate();
  const archive = useArchivePdocTemplate();
  const [editor, setEditor] = useState<PdocEditorTarget | null>(null);
  const [confirm, setConfirm] = useState<PdocTemplateRow | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  if (access.isLoading) {
    return (
      <div className="space-y-6"><PageHeader title={TITLE} />
        <Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Verificando suas permissões…</CardContent></Card></div>
    );
  }
  if (!access.canOpen) {
    return (
      <div className="space-y-6"><PageHeader title={TITLE} />
        <Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><ShieldAlert className="h-5 w-5 shrink-0" aria-hidden /> Os documentos ao paciente são da equipe clínica. Seu acesso não inclui esta área.</CardContent></Card></div>
    );
  }

  async function act(fn: () => Promise<unknown>, ok: string) {
    setNotice(null);
    try { await fn(); setNotice({ kind: "ok", text: ok }); } catch (e) { setNotice({ kind: "error", text: pdocErrorMessage(e) }); }
  }
  const onDuplicate = (r: PdocTemplateRow, scope: PdocScope) =>
    void act(() => duplicate.mutateAsync({ id: r.id, scope }), scope === "personal" ? "Cópia criada em “Meus modelos”." : "Cópia criada em “Modelos da clínica”.");
  const rows = (list.data ?? []).filter((r) => matchesTemplateSearch(r, q));

  return (
    <div className="space-y-6">
      <PageHeader
        title={TITLE}
        description="Declaração de comparecimento e outros documentos que o paciente pede. O texto se preenche sozinho com os dados do paciente, da consulta e seus; você revisa antes de emitir."
        actions={access.canPersonal || access.canInstitutional ? <Button type="button" onClick={() => setEditor({ mode: "new" })}><Plus className="h-4 w-4" aria-hidden /> Novo modelo</Button> : undefined}
      />
      {access.canPersonal ? <DocProfileCard /> : null}
      <div className="flex flex-wrap items-end gap-3">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Buscar modelo de documento" className="pl-9" placeholder="Buscar modelo…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-primary" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Mostrar arquivados
        </label>
      </div>
      {notice ? <p role={notice.kind === "error" ? "alert" : "status"} className={`text-sm ${notice.kind === "error" ? "text-destructive" : "text-success"}`}>{notice.text}</p> : null}
      {list.isLoading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Carregando modelos…</p>
      ) : list.isError ? (
        <p role="alert" className="text-sm text-destructive">Não foi possível carregar os modelos. Tente novamente.</p>
      ) : q.trim() && rows.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Nenhum modelo com “{q.trim()}”.</p>
      ) : (
        GROUPS.map((g) => {
          const items = rows.filter((r) => r.origin === g.origin);
          if (items.length === 0 && (g.origin !== "pessoal" || q.trim())) return null;
          return (
            <section key={g.origin} className="space-y-3" aria-label={g.title}>
              <div><h2 className="text-lg font-semibold">{g.title}</h2><p className="text-sm text-muted-foreground">{g.hint}</p></div>
              {items.length === 0 ? (
                <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Você ainda não tem modelo próprio. Copie um modelo da Vertexa ou crie um novo.</p>
              ) : (
                <div className="grid gap-3 lg:grid-cols-2">
                  {items.map((r) => (
                    <PatientDocTemplateCard key={r.id} row={r} canDuplicatePersonal={access.canPersonal} canDuplicateInstitutional={access.canInstitutional}
                      onEdit={() => setEditor({ mode: "edit", row: r })} onDuplicate={(scope) => onDuplicate(r, scope)}
                      onToggleArchive={() => (r.archived_at === null ? setConfirm(r) : void act(() => archive.mutateAsync({ id: r.id, archived: false }), "Modelo restaurado."))} />
                  ))}
                </div>
              )}
            </section>
          );
        })
      )}
      <PatientDocTemplateEditorDialog target={editor} canPersonal={access.canPersonal} canInstitutional={access.canInstitutional} onClose={() => setEditor(null)} onSaved={(text) => setNotice({ kind: "ok", text })} />
      <AlertDialog open={confirm !== null} onOpenChange={(o) => (!o ? setConfirm(null) : undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Arquivar “{confirm?.title}”?</AlertDialogTitle>
            <AlertDialogDescription>O modelo sai da lista na hora de emitir um documento. Os documentos já emitidos não mudam, e você pode restaurar o modelo quando quiser.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const r = confirm; setConfirm(null); if (r) void act(() => archive.mutateAsync({ id: r.id, archived: true }), "Modelo arquivado."); }}>Arquivar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
