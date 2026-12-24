// Fechamento estruturado da consulta (Quadro #3428, opção por clínica).
import { useLayoutEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";

import { ClosingSuggestions } from "@/components/clinical/ClosingSuggestions";
import { ExamRequestButton } from "@/components/exams/ExamRequestButton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { useClosing } from "@/hooks/useClosing";
import { listEncounterExams } from "@/lib/api/closing";
import { closingAsRecord, EMPTY_CLOSING, RETURN_OPTIONS, type ClosingData } from "@/lib/domain/closing";
import { todayIsoBR } from "@/lib/domain/stockMoves";
import type { RecordFields } from "../../../supabase/functions/_shared/clinical/record";

interface Props {
  closing: ReturnType<typeof useClosing>;
  encounterId: string;
  patientId: string;
  patientName: string;
  readOnly: boolean;
  /** O que faltou na última tentativa de finalizar: marcado junto do campo. */
  missing?: string[];
  /** Quadro #3428 C10: rascunho da transcrição, só com a opção ligada. */
  suggestFrom?: RecordFields;
}

function ExamList({ exams }: { exams: Array<{ id: string; title: string; items: string[] }> }) {
  return (
    <ul className="list-disc space-y-0.5 pl-5 text-sm">
      {exams.map((e) => <li key={e.id} className="break-words">{e.items.length ? e.items.join(", ") : e.title}</li>)}
    </ul>
  );
}

/** Começa com uma linha e cresce com o texto: no celular a conduta aparece inteira. */
function GrowingField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [value]);
  return <Textarea ref={ref} rows={1} aria-label={label} className="min-h-10 min-w-0 flex-1 resize-none overflow-hidden" maxLength={500} value={value} onChange={(e) => onChange(e.target.value)} />;
}

function ItemRows<T extends { text: string }>({ title, add, items, blank, onChange, extra }: {
  title: string;
  add: string;
  items: T[];
  blank: T;
  onChange: (next: T[]) => void;
  extra?: (item: T, set: (patch: Partial<T>) => void, n: number) => React.ReactNode;
}) {
  const patch = (i: number, p: Partial<T>) => onChange(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="mb-1 text-sm font-medium">{title}</legend>
      {items.map((item, i) => (
        <div key={i} className="space-y-1">
          <div className="flex items-start gap-2">
            <GrowingField label={`${title} ${i + 1}`} value={item.text} onChange={(text) => patch(i, { text } as Partial<T>)} />
            <Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label={`Remover ${title.toLowerCase()} ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
              <Trash2 className="h-4 w-4" aria-hidden />
            </Button>
          </div>
          {extra?.(item, (p) => patch(i, p), i + 1)}
        </div>
      ))}
      <Button type="button" variant="outline" disabled={items.length >= 30} onClick={() => onChange([...items, blank])}>
        <Plus className="h-4 w-4" aria-hidden /> {add}
      </Button>
    </fieldset>
  );
}

export function ClosingBlock({ closing, encounterId, patientId, patientName, readOnly, missing = [], suggestFrom }: Props) {
  const examsQ = useQuery({ queryKey: ["clinical", "closing-exams", encounterId], queryFn: () => listEncounterExams(encounterId), retry: false });
  const exams = examsQ.data ?? [];
  const c: ClosingData = closing.data ?? EMPTY_CLOSING;
  const set = (patch: Partial<ClosingData>) => closing.update({ ...c, ...patch });
  const byDate = c.returnDays === null && c.returnOn !== null;

  if (readOnly) {
    const record = closing.data ? closingAsRecord(closing.data) : null;
    // Consulta anterior à opção não tem nada a mostrar.
    if (!record && exams.length === 0) return null;
  } else if (closing.isError) {
    return (
      <Card><CardContent className="space-y-2 pt-6">
        <p role="alert" className="text-sm text-destructive">Não foi possível carregar o fechamento da consulta.</p>
        <Button variant="outline" onClick={() => void closing.refetch()}>Tentar de novo</Button>
      </CardContent></Card>
    );
  } else if (!closing.data) {
    return null;
  }

  const record = readOnly && closing.data ? closingAsRecord(closing.data) : null;
  return (
    <Card data-testid="closing-block">
      <CardHeader className="pb-2"><CardTitle className="text-base">Fechamento da consulta</CardTitle></CardHeader>
      <CardContent className="min-w-0 space-y-5">
        {readOnly ? (
          <>
            {record?.section.fields.map((f) => (
              <div key={f.id} className="space-y-1">
                <p className="text-sm font-medium">{f.label}</p>
                <p className="whitespace-pre-wrap break-words rounded-md bg-muted/40 px-3 py-2 text-sm">{record.fields[`fechamento.${f.id}`]?.value}</p>
              </div>
            ))}
            {c.hypotheses.some((h) => h.visible) ? <p className="text-xs text-muted-foreground">Visíveis ao paciente: {c.hypotheses.filter((h) => h.visible).map((h) => h.text).join("; ")}.</p> : null}
            {exams.length ? <div className="space-y-1"><p className="text-sm font-medium">Pedidos de exames</p><ExamList exams={exams} /></div> : null}
          </>
        ) : (
          <>
            {suggestFrom ? <ClosingSuggestions fields={suggestFrom} closing={c} onChange={set} /> : null}
            <ItemRows title="Diagnósticos" add="Adicionar diagnóstico" items={c.diagnoses} blank={{ text: "", cid: "" }} onChange={(diagnoses) => set({ diagnoses })}
              extra={(item, patch, n) => <Input aria-label={`CID do diagnóstico ${n}`} placeholder="CID (se quiser informar)" className="max-w-[14rem]" maxLength={12} value={item.cid} onChange={(e) => patch({ cid: e.target.value })} />} />
            <ItemRows title="Hipóteses" add="Adicionar hipótese" items={c.hypotheses} blank={{ text: "", visible: false }} onChange={(hypotheses) => set({ hypotheses })}
              extra={(item, patch) => (
                <label className="flex min-h-10 items-center gap-2 text-sm text-muted-foreground">
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={item.visible} onChange={(e) => patch({ visible: e.target.checked })} /> Visível ao paciente
                </label>
              )} />
            <ItemRows title="Condutas" add="Adicionar conduta" items={c.conducts} blank={{ text: "" }} onChange={(conducts) => set({ conducts })} />

            <fieldset className="min-w-0 space-y-2">
              <legend className="mb-1 text-sm font-medium">Exames pedidos (obrigatório)</legend>
              {exams.length ? <ExamList exams={exams} /> : null}
              <div className="flex flex-wrap items-center gap-3">
                <ExamRequestButton patientId={patientId} patientName={patientName} encounterId={encounterId} onClosed={() => void examsQ.refetch()} />
                {exams.length === 0 ? (
                  <label className="flex min-h-10 items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={c.noExams} onChange={(e) => set({ noExams: e.target.checked })} /> Nenhum exame
                  </label>
                ) : null}
              </div>
              {missing.includes("EXAMS_REQUIRED") ? <p className="text-sm text-destructive" data-testid="closing-exams-missing">Falta: fazer o pedido de exames ou marcar “Nenhum exame”.</p> : null}
            </fieldset>

            <fieldset className="min-w-0 space-y-2">
              <legend className="mb-1 text-sm font-medium">Prazo de retorno (obrigatório)</legend>
              <div className="flex flex-wrap gap-x-4">
                {RETURN_OPTIONS.map((d) => (
                  <label key={d} className="flex min-h-10 items-center gap-2 text-sm">
                    <input type="radio" name="retorno" className="h-4 w-4 accent-primary" checked={c.returnDays === d} onChange={() => set({ returnDays: d, returnOn: null })} /> {d} dias
                  </label>
                ))}
                <label className="flex min-h-10 items-center gap-2 text-sm">
                  <input type="radio" name="retorno" className="h-4 w-4 accent-primary" checked={byDate} onChange={() => set({ returnDays: null, returnOn: "" })} /> Data
                </label>
              </div>
              {byDate ? <Input type="date" aria-label="Data do retorno" className="w-auto max-w-full" min={todayIsoBR()} value={c.returnOn ?? ""} onChange={(e) => set({ returnOn: e.target.value })} /> : null}
              {missing.includes("RETURN_REQUIRED") ? <p className="text-sm text-destructive" data-testid="closing-return-missing">Falta: escolher o prazo de retorno.</p> : null}
            </fieldset>

            <p className="text-xs text-muted-foreground">Os combinados com o paciente continuam na seção Combinados do prontuário.</p>
            <p className="text-xs" role="status">
              {closing.state === "saving" ? <span className="text-muted-foreground">Salvando…</span> : null}
              {closing.state === "saved" ? <span className="text-success">Salvo</span> : null}
              {closing.state === "error" ? <span className="text-destructive">Não salvou. {closing.error}</span> : null}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
