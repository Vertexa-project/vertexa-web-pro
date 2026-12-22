// «Dados usados» (#3428 C09): o que a IA vai ler sobre o paciente, editável antes de escrever e na revisão.
import { Loader2 } from "lucide-react";

import { Field } from "@/components/fin/FinUi";
import { Textarea } from "@/components/ui/textarea";

export const MAX_DATA_TEXT = 3000;

export function ExamDataUsed({ value, date, loading, missing = [], onChange }: { value: string; missing?: string[]; date: string | null; loading?: boolean; onChange: (v: string) => void }) {
  if (loading) return <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Lendo o prontuário…</p>;
  return (
    <div className="min-w-0 space-y-2">
    {missing.length ? <p role="note" aria-label="Dados que faltam" className="rounded-md border border-warning/40 bg-warning/15 px-3 py-2 text-xs text-warning-foreground dark:text-warning">Falta no prontuário: {missing.join(", ")}. A justificativa sai sem isso; escreva abaixo se quiser.</p> : null}
    <Field label={`Dados usados${date ? ` (atendimento de ${date})` : ""}`} htmlFor="exam-data" hint={value.trim() ? "Uma informação por linha. Ajuste o que a IA vai usar." : "Não há dados do atendimento. Escreva aqui o que a justificativa deve considerar."}>
      <Textarea id="exam-data" rows={5} maxLength={MAX_DATA_TEXT} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
    </div>
  );
}
