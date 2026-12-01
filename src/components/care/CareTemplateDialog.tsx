// Modelo padrão do cronograma da clínica (só admin). Editar o modelo vale para os PRÓXIMOS cronogramas; os já criados não mudam.
import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useCareTemplate, useSaveCareTemplate } from "@/hooks/useCareSchedule";
import {
  KIND_LABEL, MAX_TEMPLATE_STEPS, generateMilestones, validateTemplate, type CareKind, type TemplateStep,
} from "@/lib/domain/careSchedule";
import { isoDateBRText } from "@/lib/domain/patientReminders";
import { todayIsoBR } from "@/lib/domain/stockMoves";

interface Row extends TemplateStep { key: number; examsText: string }
let seq = 0;
const toRow = (s: TemplateStep): Row => ({ ...s, key: ++seq, examsText: s.exams.join(", ") });
const parseExams = (t: string): string[] => t.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);

export function CareTemplateDialog({ clinicId, onClose }: { clinicId: string; onClose: () => void }) {
  const { data, isLoading } = useCareTemplate(clinicId);
  const save = useSaveCareTemplate(clinicId);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (data) setRows(data.steps.map(toRow)); }, [data]);

  const steps = (): TemplateStep[] => rows.map((r) => ({ day: r.day, title: r.title.trim(), kind: r.kind, exams: parseExams(r.examsText) }));
  const patch = (key: number, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const submit = (list: TemplateStep[]) => {
    const invalid = validateTemplate(list);
    if (invalid) { setError(invalid); return; }
    setError(null);
    save.mutateAsync(list).then(onClose).catch(() => setError("Não foi possível salvar o modelo. Tente novamente."));
  };
  const preview = generateMilestones(todayIsoBR(), steps(), todayIsoBR());

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Modelo do cronograma</DialogTitle>
          <DialogDescription>Vale para os próximos cadastros. Cronogramas que já existem não mudam; cada paciente pode ajustar as suas datas.</DialogDescription>
        </DialogHeader>
        <DialogBody className="min-w-0 space-y-3">
          {isLoading ? <Skeleton className="h-24 w-full" /> : (
            <ul className="space-y-3">
              {rows.map((r, i) => (
                <li key={r.key} className="min-w-0 space-y-2 rounded-md border p-3" aria-label={`Marco ${i + 1}`}>
                  <div className="flex min-w-0 flex-wrap items-end gap-2">
                    <div className="space-y-1">
                      <Label htmlFor={`tpl-day-${r.key}`}>Dia</Label>
                      <Input id={`tpl-day-${r.key}`} type="number" min={0} max={365} className="w-20" value={Number.isFinite(r.day) ? r.day : ""} onChange={(e) => patch(r.key, { day: e.target.value === "" ? Number.NaN : Number(e.target.value) })} />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1" style={{ minWidth: "10rem" }}>
                      <Label htmlFor={`tpl-title-${r.key}`}>Título</Label>
                      <Input id={`tpl-title-${r.key}`} maxLength={80} value={r.title} onChange={(e) => patch(r.key, { title: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`tpl-kind-${r.key}`}>Tipo</Label>
                      <select id={`tpl-kind-${r.key}`} className="h-10 rounded-md border bg-background px-2 text-sm" value={r.kind} onChange={(e) => patch(r.key, { kind: e.target.value as CareKind })}>
                        {(Object.keys(KIND_LABEL) as CareKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                      </select>
                    </div>
                    <Button type="button" size="sm" variant="ghost" aria-label={`Remover marco ${i + 1}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  </div>
                  {r.kind === "exams" ? (
                    <div className="space-y-1">
                      <Label htmlFor={`tpl-ex-${r.key}`}>Exames sugeridos (separados por vírgula, opcional)</Label>
                      <Input id={`tpl-ex-${r.key}`} value={r.examsText} onChange={(e) => patch(r.key, { examsText: e.target.value })} placeholder="Hemograma, Glicemia" />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <Button type="button" size="sm" variant="outline" disabled={rows.length >= MAX_TEMPLATE_STEPS} onClick={() => setRows((rs) => [...rs, toRow({ day: (rs.at(-1)?.day ?? 0) + 15, title: "", kind: "contact", exams: [] })])}>
            <Plus className="h-4 w-4" aria-hidden />Novo marco
          </Button>
          {preview.length > 0 ? (
            <p className="break-words text-xs text-muted-foreground" data-testid="modelo-previa">
              Quem começar hoje terá: {preview.map((p) => `D${p.day} ${isoDateBRText(p.due_on)}`).join(" · ")}
            </p>
          ) : null}
          {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        </DialogBody>
        <DialogFooter className="flex-wrap">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant="outline" disabled={save.isPending} onClick={() => submit([])}>Restaurar modelo de fábrica</Button>
          <Button onClick={() => submit(steps())} disabled={save.isPending}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            Salvar modelo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
