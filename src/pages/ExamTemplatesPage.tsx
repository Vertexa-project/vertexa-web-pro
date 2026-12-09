// Configurações › Modelos de pedido de exame (#2660 E3): criar, ver, editar, copiar, arquivar e restaurar; busca por nome.
import { useState } from "react";
import { Loader2, Plus, Search, ShieldAlert } from "lucide-react";

import { ExamTemplateCard } from "@/components/exams/ExamTemplateCard";
import { ExamTemplateEditorDialog, type ExamEditorTarget } from "@/components/exams/ExamTemplateEditorDialog";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useArchiveExamTemplate, useDuplicateExamTemplate, useExamTemplates } from "@/hooks/useExamTemplates";
import { useTemplatesAccess } from "@/hooks/useTemplatesAccess";
import type { ExamTemplateOrigin, ExamTemplateRow, ExamTemplateScope } from "@/lib/api/examTemplates";
import { examErrorMessage, matchesSearch } from "@/lib/domain/examRequest";

const GROUPS: { origin: ExamTemplateOrigin; title: string; hint: string }[] = [
  { origin: "pessoal", title: "Meus modelos", hint: "Só você vê e usa." },
  { origin: "clinica", title: "Modelos da clínica", hint: "Toda a equipe clínica pode usar." },
  { origin: "plataforma", title: "Modelos da Vertexa", hint: "Prontos para usar. Não mudam: copie para adaptar ao seu jeito." },
];

export function ExamTemplatesPage() {
  const access = useTemplatesAccess();
  const [showArchived, setShowArchived] = useState(false);
  const [q, setQ] = useState("");
  const list = useExamTemplates(showArchived, access.canOpen);
  const duplicate = useDuplicateExamTemplate();
  const archive = useArchiveExamTemplate();
  const [editor, setEditor] = useState<ExamEditorTarget | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  if (access.isLoading) {
    return (
      <div className="space-y-6"><PageHeader title="Modelos de pedido de exame" />
        <Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Verificando suas permissões…</CardContent></Card></div>
    );
  }
  if (!access.canOpen) {
    return (
      <div className="space-y-6"><PageHeader title="Modelos de pedido de exame" />
        <Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><ShieldAlert className="h-5 w-5 shrink-0" aria-hidden /> Os modelos de pedido de exame são da equipe clínica. Seu acesso não inclui esta área.</CardContent></Card></div>
    );
  }

  async function act(fn: () => Promise<unknown>, ok: string) {
    setNotice(null);
    try { await fn(); setNotice({ kind: "ok", text: ok }); } catch (e) { setNotice({ kind: "error", text: examErrorMessage(e) }); }
  }
  const onDuplicate = (r: ExamTemplateRow, scope: ExamTemplateScope) =>
    void act(() => duplicate.mutateAsync({ id: r.id, scope }), scope === "personal" ? "Cópia criada em “Meus modelos”." : "Cópia criada em “Modelos da clínica”.");
  const rows = (list.data ?? []).filter((r) => matchesSearch(r, q));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Modelos de pedido de exame"
        description="Seus exames de sempre, prontos. Ao pedir para um paciente, a justificativa de cada exame é reescrita a partir do atendimento e você revisa antes de emitir."
        actions={access.canPersonal || access.canInstitutional ? <Button type="button" onClick={() => setEditor({ mode: "new" })}><Plus className="h-4 w-4" aria-hidden /> Novo modelo</Button> : undefined}
      />
      <div className="flex flex-wrap items-end gap-3">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Buscar modelo de exame" className="pl-9" placeholder="Buscar exame…" value={q} onChange={(e) => setQ(e.target.value)} />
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
                    <ExamTemplateCard key={r.id} row={r} canDuplicatePersonal={access.canPersonal} canDuplicateInstitutional={access.canInstitutional}
                      onEdit={() => setEditor({ mode: "edit", row: r })} onDuplicate={(scope) => onDuplicate(r, scope)}
                      onToggleArchive={() => void act(() => archive.mutateAsync({ id: r.id, archived: r.archived_at === null }), r.archived_at === null ? "Modelo arquivado." : "Modelo restaurado.")} />
                  ))}
                </div>
              )}
            </section>
          );
        })
      )}
      <ExamTemplateEditorDialog target={editor} canPersonal={access.canPersonal} canInstitutional={access.canInstitutional} onClose={() => setEditor(null)} onSaved={(text) => setNotice({ kind: "ok", text })} />
    </div>
  );
}
