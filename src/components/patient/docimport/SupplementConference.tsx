import { Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DocPreview } from "./DocPreview";
import { possibleRepeat } from "./supplementRepeat";
import { DEMO_BADGE } from "@/lib/domain/docImport";
import {
  chooseLibrary, importStatus, setConfItem, setStartsOn, type ImportState, type PlannedItem, type SuppReadResult,
} from "@/lib/domain/supplementImport";
import { NOTES_MAX } from "@/lib/domain/supplementForm";
import { cn } from "@/lib/utils";
import type { Supplement } from "@/types/db";

interface Props {
  result: SuppReadResult;
  state: ImportState;
  planned: PlannedItem[];
  /** Itens que o paciente já tem (para o aviso de possível repetição). */
  existing: readonly Supplement[];
  today: string;
  onChange: (next: ImportState) => void;
  sourceLabel: string;
  /** Texto colado (sem arquivo): muda os rótulos de origem e o aviso do modo demonstração. */
  pasted?: boolean;
  previewUrl: string | null;
  isImage?: boolean;
  pdfBytes?: ArrayBuffer | null;
  /** DOCX ou texto colado: aparece ao lado, no lugar do arquivo. */
  docText?: string | null;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onDiscard: () => void;
}

const WARN = "rounded-md border border-warning/40 bg-warning/15 px-3 py-2 text-sm text-warning-foreground dark:text-warning";

function ItemCard({ p, repeat, state, onChange, disabled, pasted }: { p: PlannedItem; repeat: Supplement | null; state: ImportState; onChange: (n: ImportState) => void; disabled: boolean; pasted: boolean }) {
  const { conf, source } = p;
  const id = `supimp-${p.id}`;
  const set = (patch: Partial<typeof conf>) => onChange(setConfItem(state, p.id, patch));
  const pending = conf.include && source.uncertain && !conf.checked;
  return (
    <li className={cn("space-y-3 rounded-lg border p-3", pending ? "border-warning/60 bg-warning/5" : "bg-card", !conf.include && "opacity-60")} data-testid={`supimp-item-${p.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-[44px] min-w-0 flex-1 basis-[12rem] cursor-pointer items-center gap-2 text-sm font-medium text-foreground" htmlFor={`${id}-include`}>
          <input id={`${id}-include`} type="checkbox" className="h-5 w-5 shrink-0" checked={conf.include} disabled={disabled} onChange={(e) => set({ include: e.target.checked })} />
          <span className="min-w-0 break-words">{conf.name.trim() || "Linha sem nome"}</span>
        </label>
        {source.isCompounded ? <Badge tone="muted">Manipulado</Badge> : null}
        {source.optional ? <Badge tone="muted">Opcional</Badge> : null}
        {source.uncertain ? <Badge tone="warning">A conferir</Badge> : null}
      </div>

      {conf.include ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={`${id}-name`}>Nome</Label>
              <Input id={`${id}-name`} value={conf.name} disabled={disabled} onChange={(e) => set({ name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-dose`}>Dose</Label>
              <Input id={`${id}-dose`} value={conf.dose} disabled={disabled} placeholder="Ex.: 6 g, 1 cápsula" onChange={(e) => set({ dose: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-moment`}>Quando tomar</Label>
              <Input id={`${id}-moment`} value={conf.moment} disabled={disabled} placeholder="Ex.: junto ao almoço" onChange={(e) => set({ moment: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-freq`}>Frequência</Label>
              <Input id={`${id}-freq`} value={conf.frequency} disabled={disabled} placeholder="Ex.: diariamente, 2x ao dia" onChange={(e) => set({ frequency: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-days`}>Duração (dias)</Label>
              <Input id={`${id}-days`} inputMode="numeric" value={conf.days} disabled={disabled} placeholder="Sem fim" onChange={(e) => set({ days: e.target.value.replace(/[^\d]/g, "") })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-brand`}>Marca indicada</Label>
              <Input id={`${id}-brand`} value={conf.brand} disabled={disabled} placeholder="Opcional" onChange={(e) => set({ brand: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-reminder`}>Lembrete às</Label>
              <Input id={`${id}-reminder`} type="time" value={conf.reminder} disabled={disabled} onChange={(e) => set({ reminder: e.target.value })} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={`${id}-notes`}>Observação para o paciente ({conf.notes.length}/{NOTES_MAX})</Label>
              <Textarea id={`${id}-notes`} rows={2} value={conf.notes} disabled={disabled} className="min-h-[60px]" onChange={(e) => set({ notes: e.target.value })} />
            </div>
          </div>

          {p.suggestion && p.action !== "skip" ? (
            <fieldset className={cn("min-w-0 space-y-1 rounded-md border p-2.5", conf.libraryChoice ? "" : "border-primary bg-primary/5")} disabled={disabled} data-testid={`supimp-library-${p.id}`}>
              <legend className="max-w-full break-words px-1 text-xs font-semibold text-foreground">
                «{source.name}» não está no catálogo. Parecido: {p.suggestion.name}
              </legend>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
                <input type="radio" name={`${id}-lib`} className="h-5 w-5 shrink-0" checked={conf.libraryChoice === "document"} onChange={() => onChange(chooseLibrary(state, source, "document"))} />
                Manter como no documento
              </label>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
                <input type="radio" name={`${id}-lib`} className="h-5 w-5 shrink-0" checked={conf.libraryChoice === "catalog"} onChange={() => onChange(chooseLibrary(state, source, "catalog"))} />
                Usar o nome «{p.suggestion.name}» (dose e horário continuam os do documento)
              </label>
            </fieldset>
          ) : null}

          {source.source ? (
            <p className="break-words rounded-md bg-muted/50 px-2.5 py-1.5 text-xs text-muted-foreground">
              <span className="font-medium">{pasted ? "Texto colado" : `Texto do documento${source.page ? ` (página ${source.page})` : ""}`}:</span> «{source.source}»
            </p>
          ) : null}

          {source.uncertain ? (
            <div className="space-y-1.5">
              {source.reason ? <p className="text-xs text-primary-ink">{source.reason}</p> : null}
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm" htmlFor={`${id}-checked`}>
                <input id={`${id}-checked`} type="checkbox" className="h-5 w-5 shrink-0" checked={conf.checked} disabled={disabled} onChange={(e) => set({ checked: e.target.checked })} />
                Conferi este item
              </label>
            </div>
          ) : null}

          {repeat ? (
            <p className={WARN} role="status">
              Possível repetição: «{repeat.name}»{repeat.dose ? ` (${repeat.dose})` : ""} já está ativo na lista. Confira antes de confirmar; se for o mesmo, desmarque este item.
            </p>
          ) : null}

          {p.duplicate ? (
            <fieldset className="space-y-1.5 rounded-md border border-warning/40 bg-warning/10 p-2.5" disabled={disabled}>
              <legend className="px-1 text-xs font-semibold text-foreground">
                Já existe «{p.duplicate.name}»{p.duplicate.dose ? ` (${p.duplicate.dose})` : ""} ativo na lista
              </legend>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
                <input type="radio" name={`${id}-dup`} className="h-5 w-5 shrink-0" checked={conf.onDuplicate === "keep"} onChange={() => set({ onDuplicate: "keep" })} />
                Manter o que já está (não importar este)
              </label>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
                <input type="radio" name={`${id}-dup`} className="h-5 w-5 shrink-0" checked={conf.onDuplicate === "replace"} onChange={() => set({ onDuplicate: "replace" })} />
                Substituir pelo novo (o histórico de “tomado” continua)
              </label>
            </fieldset>
          ) : null}

          {p.error ? <p role="alert" className="text-xs text-destructive">{p.error}</p> : null}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">Fora da lista: não será criado.</p>
      )}
    </li>
  );
}

/** Conferência dos suplementos lidos: lista para corrigir e confirmar. Nada foi salvo antes do botão final. */
export function SupplementConference(p: Props) {
  const status = importStatus(p.planned);
  return (
    <Card data-testid="supplement-conference">
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Conferência · suplementos lidos pela Vertexa IA</CardTitle>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="warning">Nada foi salvo ainda</Badge>
            {p.result.mode === "demo" ? <Badge tone="muted">Modo demonstração</Badge> : null}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          Leitura {p.sourceLabel}. Confira cada item com o documento, corrija o que for preciso e confirme: os itens entram na aba Suplementos, com lembrete no app do paciente. A Vertexa IA não diagnostica nem prescreve.
        </p>
        {p.result.mode === "demo" ? <p className="text-xs text-muted-foreground">{p.pasted ? "Modo demonstração: leio o texto por regras simples até a Vertexa IA ser ativada neste ambiente." : DEMO_BADGE}</p> : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {p.result.notice ? <p role="status" className={WARN}>{p.result.notice}</p> : null}
        {p.result.warnings.map((w) => <p key={w} role="alert" className={WARN}>{w}</p>)}

        <div className="grid gap-4 lg:grid-cols-2">
          <DocPreview previewUrl={p.previewUrl} isImage={Boolean(p.isImage)} pdfBytes={p.pdfBytes} docText={p.docText} title={p.pasted ? "Texto colado" : "Documento enviado"} />
          <div className="min-w-0 space-y-4">
            {p.result.items.length > 0 ? (
              <>
                <div className="max-w-xs space-y-1.5">
                  <Label htmlFor="supimp-starts">Itens com duração começam em</Label>
                  <Input id="supimp-starts" type="date" value={p.state.startsOn} disabled={p.busy} onChange={(e) => p.onChange(setStartsOn(p.state, e.target.value))} />
                </div>
                <ul className="space-y-3">
                  {p.planned.map((it) => <ItemCard key={it.id} p={it} repeat={it.duplicate ? null : possibleRepeat(it.conf.name, p.existing, p.today)} state={p.state} onChange={p.onChange} disabled={p.busy} pasted={Boolean(p.pasted)} />)}
                </ul>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Nenhum item foi lido.</p>
            )}

            {p.result.skipped.length > 0 ? (
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">{p.result.skipped.length} {p.result.skipped.length === 1 ? "título ou aviso do documento" : "títulos e avisos do documento"} que não {p.result.skipped.length === 1 ? "virou" : "viraram"} item</summary>
                <ul className="mt-1 list-inside list-disc break-words">
                  {p.result.skipped.map((l) => <li key={l}>{l}</li>)}
                </ul>
              </details>
            ) : null}
          </div>
        </div>

        {p.error ? <p role="alert" className="text-sm text-destructive">{p.error}</p> : null}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
          <span className="mr-auto min-w-0 basis-full text-sm text-muted-foreground sm:basis-auto" aria-live="polite">{status.hint}</span>
          <Button type="button" variant="outline" disabled={p.busy} onClick={p.onDiscard}>Descartar</Button>
          <Button type="button" disabled={!status.canConfirm || p.busy} onClick={p.onConfirm}>
            {p.busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            Confirmar e criar itens
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
