import { Archive, ArchiveRestore, Copy, History, Pencil, Star, StarOff, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { TemplateRow } from "@/lib/api/clinicalTemplates";
import { KIND_LABEL } from "@/lib/clinical/templateDraft";

interface Props {
  row: TemplateRow;
  disciplineLabel: string | null;
  canDuplicatePersonal: boolean;
  canDuplicateInstitutional: boolean;
  onEdit: () => void;
  onDuplicate: (scope: "personal" | "institutional") => void;
  onToggleDefault: () => void;
  onToggleArchive: () => void;
  onDelete: () => void;
  onVersions: () => void;
}

function fieldCount(row: TemplateRow): number {
  return row.sections.filter((s) => !s.system).reduce((n, s) => n + s.fields.length, 0);
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

export function TemplateCard({ row, disciplineLabel, canDuplicatePersonal, canDuplicateInstitutional, onEdit, onDuplicate, onToggleDefault, onToggleArchive, onDelete, onVersions }: Props) {
  const archived = row.archived_at !== null;
  const slot = `${row.kind === "retorno" ? "retorno" : "primeira consulta"}${disciplineLabel ? ` de ${disciplineLabel}` : ""}`;
  return (
    <Card data-testid="template-card" className={archived ? "opacity-75" : undefined}>
      <CardContent className="space-y-3 p-4">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 break-words text-base font-semibold">{row.name}</h3>
            {row.is_default ? (
              <Badge tone="primary" className="gap-1">
                <Star className="h-3 w-3" aria-hidden /> Padrão
              </Badge>
            ) : null}
            {archived ? <Badge tone="muted">Arquivado</Badge> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="info">{KIND_LABEL[row.kind]}</Badge>
            <Badge tone="outline">{disciplineLabel ?? "Todas as especialidades"}</Badge>
            <Badge tone="muted">Versão {row.version}</Badge>
          </div>
          {row.description ? <p className="text-sm text-muted-foreground">{row.description}</p> : null}
          <p className="text-xs text-muted-foreground">
            {plural(fieldCount(row), "campo", "campos")} em {plural(row.sections.filter((s) => !s.system).length, "seção", "seções")}
            {row.used_count > 0 ? ` · usado em ${row.used_count} ${row.used_count === 1 ? "atendimento" : "atendimentos"}` : " · ainda não usado"}
            {row.is_default ? ` · padrão ${row.kind === "retorno" ? "do" : "da"} ${slot}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {row.can_edit && !archived ? (
            <Button type="button" variant="outline" size="sm" onClick={onEdit}>
              <Pencil className="h-4 w-4" aria-hidden /> Editar
            </Button>
          ) : null}
          {canDuplicatePersonal ? (
            <Button type="button" variant="outline" size="sm" onClick={() => onDuplicate("personal")}>
              <Copy className="h-4 w-4" aria-hidden /> Duplicar para mim
            </Button>
          ) : null}
          {canDuplicateInstitutional ? (
            <Button type="button" variant="outline" size="sm" onClick={() => onDuplicate("institutional")}>
              <Copy className="h-4 w-4" aria-hidden /> Duplicar para a clínica
            </Button>
          ) : null}
          {row.can_edit && !archived ? (
            <Button type="button" variant="outline" size="sm" onClick={onToggleDefault}>
              {row.is_default ? <StarOff className="h-4 w-4" aria-hidden /> : <Star className="h-4 w-4" aria-hidden />}
              {row.is_default ? "Tirar o padrão" : "Definir como padrão"}
            </Button>
          ) : null}
          <Button type="button" variant="outline" size="sm" onClick={onVersions}>
            <History className="h-4 w-4" aria-hidden /> Versões
          </Button>
          {row.can_edit ? (
            <Button type="button" variant="outline" size="sm" onClick={onToggleArchive}>
              {archived ? <ArchiveRestore className="h-4 w-4" aria-hidden /> : <Archive className="h-4 w-4" aria-hidden />}
              {archived ? "Desarquivar" : "Arquivar"}
            </Button>
          ) : null}
          {row.can_edit && row.used_count === 0 ? (
            <Button type="button" variant="outline" size="sm" onClick={onDelete}>
              <Trash2 className="h-4 w-4" aria-hidden /> Apagar
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
