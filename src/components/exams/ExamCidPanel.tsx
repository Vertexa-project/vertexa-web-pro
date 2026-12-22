// CID do pedido (#3428 C09): vale para todos os exames. A sugestão vem do prontuário e só entra quando a médica toca em «Usar»; antes de
// emitir ela confirma. Código que não está na tabela oficial é avisado.
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";

import { Field } from "@/components/fin/FinUi";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { knownCids, type CidSuggestion } from "@/lib/api/examRequest";
import { cidsToText, parseCidsText } from "@/lib/domain/examRequest";

export function ExamCidPanel({ value, used, suggestions, note, confirmed, error, onChange, onConfirm }: {
  value: string; /** todos os CIDs que vão no pedido */ used: string[]; suggestions: CidSuggestion[]; note: string | null; confirmed: boolean; error: string | null;
  onChange: (v: string) => void; onConfirm: (v: boolean) => void;
}) {
  const codes = [...new Set(used)].sort();
  const known = useQuery({ queryKey: ["cid10", codes], queryFn: () => knownCids(codes), enabled: codes.length > 0, staleTime: Infinity });
  const unknown = known.data ? codes.filter((c) => !known.data.includes(c)) : [];
  const chosen = parseCidsText(value).cids;
  const pending = suggestions.filter((s) => !chosen.some((c) => c.code === s.code));
  return (
    <section aria-label="CID do pedido" className="min-w-0 space-y-2 rounded-md border p-3">
      <Field label="CID do pedido (vale para todos os exames), um por linha" htmlFor="exam-order-cid">
        <Textarea id="exam-order-cid" rows={2} value={value} onChange={(e) => onChange(e.target.value)} placeholder="E66.9 — Obesidade" />
      </Field>
      {pending.length > 0 ? (
        <ul aria-label="CID sugerido pelo prontuário" className="space-y-2">
          {pending.map((s) => (
            <li key={s.code} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 basis-48 break-words">Sugestão: <strong>{s.code}</strong> {s.label}<span className="block text-xs text-muted-foreground">No prontuário: {s.source}</span></span>
              <Button type="button" variant="outline" className="min-h-10" aria-label={`Usar ${s.code} no pedido`} onClick={() => onChange(cidsToText([...chosen, { code: s.code, label: s.label.slice(0, 120) }]))}><Plus className="h-4 w-4" aria-hidden /> Usar</Button>
            </li>
          ))}
        </ul>
      ) : note && !value.trim() ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      {unknown.length > 0 ? <p role="status" className="text-xs text-warning-foreground dark:text-warning">Não está na tabela oficial CID-10 do DATASUS: {unknown.join(", ")}. Confira.</p> : null}
      {codes.length > 0 ? (
        <label className="flex min-h-10 cursor-pointer items-center gap-3 text-sm">
          <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={confirmed} onChange={(e) => onConfirm(e.target.checked)} />
          <span>Conferi o CID ({codes.join(", ")})</span>
        </label>
      ) : null}
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
    </section>
  );
}
