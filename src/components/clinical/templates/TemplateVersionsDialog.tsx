import { Loader2 } from "lucide-react";

import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTemplateVersions } from "@/hooks/useClinicalTemplates";
import { formatDateTimeBr } from "@/lib/clinical/display";

/** Histórico de versões (só leitura): cada edição guarda a versão anterior, e o prontuário feito guarda a que usou. */
export function TemplateVersionsDialog({ templateId, name, onClose }: { templateId: string | null; name: string; onClose: () => void }) {
  const q = useTemplateVersions(templateId);
  return (
    <Dialog open={templateId !== null} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="break-words pr-6">Versões de “{name}”</DialogTitle>
          <DialogDescription>Cada vez que o modelo é editado, uma nova versão é guardada. Prontuários já feitos não mudam.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {q.isLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Carregando…
            </p>
          ) : q.isError ? (
            <p role="alert" className="text-sm text-destructive">
              Não foi possível carregar as versões.
            </p>
          ) : (
            <ul className="divide-y rounded-md border" data-testid="version-list">
              {(q.data ?? []).map((v) => (
                <li key={v.version} className="space-y-0.5 px-3 py-2 text-sm">
                  <p className="font-medium">
                    Versão {v.version} · {v.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTimeBr(v.changed_at)}
                    {v.changed_by_name ? ` · ${v.changed_by_name}` : ""} · {v.sections.filter((s) => !s.system).reduce((n, s) => n + s.fields.length, 0)} campos
                  </p>
                </li>
              ))}
            </ul>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
