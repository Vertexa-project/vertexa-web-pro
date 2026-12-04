// Configurações › Modelos de prontuário (Entrega 5, PRT-01): criar, duplicar, editar com versão, arquivar e definir o padrão.
import { useMemo, useState } from "react";
import { Loader2, Plus, ShieldAlert } from "lucide-react";

import { TemplateCard } from "@/components/clinical/templates/TemplateCard";
import { TemplateEditorDialog, type EditorTarget } from "@/components/clinical/templates/TemplateEditorDialog";
import { TemplateVersionsDialog } from "@/components/clinical/templates/TemplateVersionsDialog";
import { NativeSelect } from "@/components/clinical/templates/NativeSelect";
import { PageHeader } from "@/components/PageHeader";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useArchiveTemplate, useDeleteTemplate, useDuplicateTemplate, useSetDefaultTemplate, useTemplates } from "@/hooks/useClinicalTemplates";
import { useDisciplinesList } from "@/hooks/useDisciplines";
import { useTemplatesAccess } from "@/hooks/useTemplatesAccess";
import { templateErrorMessage, type TemplateKind, type TemplateOrigin, type TemplateRow, type TemplateScope } from "@/lib/api/clinicalTemplates";
import { KIND_LABEL, ORIGIN_LABEL } from "@/lib/clinical/templateDraft";

const GROUPS: { origin: TemplateOrigin; title: string; hint: string }[] = [
  { origin: "pessoal", title: "Meus modelos", hint: "Só você vê e usa." },
  { origin: "clinica", title: "Modelos da clínica", hint: "Toda a equipe clínica pode usar." },
  { origin: "plataforma", title: "Padrão Vertexa", hint: "Modelos prontos. Não mudam: duplique para adaptar ao seu jeito." },
];

export function ClinicalTemplatesPage() {
  const access = useTemplatesAccess();
  const [showArchived, setShowArchived] = useState(false);
  const [kindFilter, setKindFilter] = useState<"" | TemplateKind>("");
  const list = useTemplates(showArchived, access.canOpen);
  const disciplines = useDisciplinesList();
  const duplicate = useDuplicateTemplate();
  const archive = useArchiveTemplate();
  const setDefault = useSetDefaultTemplate();
  const remove = useDeleteTemplate();

  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [versions, setVersions] = useState<TemplateRow | null>(null);
  const [toDelete, setToDelete] = useState<TemplateRow | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const label = useMemo(() => new Map((disciplines.data ?? []).map((d) => [d.code, d.label])), [disciplines.data]);
  const rows = (list.data ?? []).filter((r) => !kindFilter || r.kind === kindFilter);

  if (access.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Modelos de prontuário" />
        <Card>
          <CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Verificando suas permissões…
          </CardContent>
        </Card>
      </div>
    );
  }
  if (!access.canOpen) {
    return (
      <div className="space-y-6">
        <PageHeader title="Modelos de prontuário" />
        <Card>
          <CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground">
            <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden /> Os modelos de prontuário são da equipe clínica. Seu acesso não inclui esta área.
          </CardContent>
        </Card>
      </div>
    );
  }

  async function act(fn: () => Promise<unknown>, ok: string) {
    setNotice(null);
    try {
      await fn();
      setNotice({ kind: "ok", text: ok });
    } catch (e) {
      setNotice({ kind: "error", text: templateErrorMessage(e) });
    }
  }

  const onDuplicate = (r: TemplateRow, scope: TemplateScope) =>
    void act(() => duplicate.mutateAsync({ id: r.id, scope }), scope === "personal" ? "Cópia criada em “Meus modelos”." : "Cópia criada em “Modelos da clínica”.");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Modelos de prontuário"
        description="Escolha como a consulta é registrada: modelos seus, da clínica ou os prontos da Vertexa. Editar um modelo cria uma nova versão e não muda prontuários já feitos."
        actions={
          access.canPersonal || access.canInstitutional ? (
            <Button type="button" onClick={() => setEditor({ mode: "new" })}>
              <Plus className="h-4 w-4" aria-hidden /> Novo modelo
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm font-medium">
          Tipo de consulta
          <NativeSelect className="sm:w-56" value={kindFilter} onChange={(e) => setKindFilter(e.target.value as "" | TemplateKind)}>
            <option value="">Todos</option>
            <option value="inicial">{KIND_LABEL.inicial}</option>
            <option value="retorno">{KIND_LABEL.retorno}</option>
          </NativeSelect>
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-primary" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Mostrar arquivados
        </label>
      </div>

      {notice ? (
        <p role={notice.kind === "error" ? "alert" : "status"} className={`text-sm ${notice.kind === "error" ? "text-destructive" : "text-success"}`}>
          {notice.text}
        </p>
      ) : null}

      {list.isLoading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Carregando modelos…
        </p>
      ) : list.isError ? (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível carregar os modelos. Tente novamente.
        </p>
      ) : (
        GROUPS.map((g) => {
          const items = rows.filter((r) => r.origin === g.origin);
          if (items.length === 0 && g.origin !== "pessoal") return null;
          return (
            <section key={g.origin} className="space-y-3" aria-label={ORIGIN_LABEL[g.origin]}>
              <div>
                <h2 className="text-lg font-semibold">{g.title}</h2>
                <p className="text-sm text-muted-foreground">{g.hint}</p>
              </div>
              {items.length === 0 ? (
                <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                  Você ainda não tem modelo próprio. Duplique um modelo da clínica ou da Vertexa, ou crie um novo.
                </p>
              ) : (
                <div className="grid gap-3 lg:grid-cols-2">
                  {items.map((r) => (
                    <TemplateCard
                      key={r.id}
                      row={r}
                      disciplineLabel={r.discipline ? label.get(r.discipline) ?? r.discipline : null}
                      canDuplicatePersonal={access.canPersonal}
                      canDuplicateInstitutional={access.canInstitutional}
                      onEdit={() => setEditor({ mode: "edit", row: r })}
                      onDuplicate={(scope) => onDuplicate(r, scope)}
                      onToggleDefault={() =>
                        void act(() => setDefault.mutateAsync({ id: r.id, isDefault: !r.is_default }), r.is_default ? "Este modelo não é mais o padrão." : "Padrão definido.")
                      }
                      onToggleArchive={() =>
                        void act(() => archive.mutateAsync({ id: r.id, archived: r.archived_at === null }), r.archived_at === null ? "Modelo arquivado." : "Modelo desarquivado.")
                      }
                      onDelete={() => setToDelete(r)}
                      onVersions={() => setVersions(r)}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })
      )}

      <TemplateEditorDialog
        target={editor}
        onClose={() => setEditor(null)}
        canInstitutional={access.canInstitutional}
        canPersonal={access.canPersonal}
        onSaved={(text) => setNotice({ kind: "ok", text })}
      />
      <TemplateVersionsDialog templateId={versions?.id ?? null} name={versions?.name ?? ""} onClose={() => setVersions(null)} />

      <AlertDialog open={toDelete !== null} onOpenChange={(o) => (!o ? setToDelete(null) : undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar “{toDelete?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Este modelo nunca foi usado em um atendimento, por isso pode ser apagado. Modelos já usados só podem ser arquivados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const r = toDelete;
                setToDelete(null);
                if (r) void act(() => remove.mutateAsync({ id: r.id }), "Modelo apagado.");
              }}
            >
              Apagar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
