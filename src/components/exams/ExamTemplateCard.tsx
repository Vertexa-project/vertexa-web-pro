import { Archive, ArchiveRestore, Copy, Pencil } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { ExamTemplateRow, ExamTemplateScope } from "@/lib/api/examTemplates";

const ORIGIN_LABEL = { plataforma: "Vertexa", clinica: "Clínica", pessoal: "Meu" } as const;

export function ExamTemplateCard({ row, canDuplicatePersonal, canDuplicateInstitutional, onEdit, onDuplicate, onToggleArchive }: {
  row: ExamTemplateRow; canDuplicatePersonal: boolean; canDuplicateInstitutional: boolean;
  onEdit: () => void; onDuplicate: (scope: ExamTemplateScope) => void; onToggleArchive: () => void;
}) {
  const archived = row.archived_at !== null;
  return (
    <Card data-testid="exam-template-card" className={archived ? "opacity-75" : undefined}>
      <CardContent className="space-y-3 p-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 break-words text-base font-semibold">{row.title}</h3>
            <Badge tone="outline">{ORIGIN_LABEL[row.origin]}</Badge>
            {archived ? <Badge tone="muted">Arquivado</Badge> : null}
          </div>
          <p className="line-clamp-3 break-words text-sm text-muted-foreground">{row.evaluates || row.requests}</p>
          <p className="break-words text-xs text-muted-foreground">
            {row.cids.length ? `CID-10: ${row.cids.map((c) => c.code).join(", ")}` : "Sem CID"} · {row.orientations.length === 0 ? "Sem orientações" : `${row.orientations.length} ${row.orientations.length === 1 ? "orientação" : "orientações"}`}
            {row.used_count > 0 ? ` · usado em ${row.used_count} ${row.used_count === 1 ? "pedido" : "pedidos"}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {row.can_edit && !archived ? <Button type="button" size="sm" variant="outline" onClick={onEdit}><Pencil className="h-4 w-4" aria-hidden /> {"Ver e editar"}</Button> : null}
          {!row.can_edit || archived ? <Button type="button" size="sm" variant="outline" onClick={onEdit}>Ver</Button> : null}
          {canDuplicatePersonal ? <Button type="button" size="sm" variant="outline" onClick={() => onDuplicate("personal")}><Copy className="h-4 w-4" aria-hidden /> Copiar para mim</Button> : null}
          {canDuplicateInstitutional && row.origin !== "clinica" ? <Button type="button" size="sm" variant="outline" onClick={() => onDuplicate("institutional")}><Copy className="h-4 w-4" aria-hidden /> Copiar para a clínica</Button> : null}
          {row.can_edit ? (
            <Button type="button" size="sm" variant="ghost" onClick={onToggleArchive}>
              {archived ? <><ArchiveRestore className="h-4 w-4" aria-hidden /> Restaurar</> : <><Archive className="h-4 w-4" aria-hidden /> Arquivar</>}
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
