// "Nova tarefa" por frase (Quadro #2114 · E6): parser determinístico (sem IA) → prévia → salvar. Paciente ambíguo pede escolha.
import { useEffect, useState } from "react";
import { Loader2, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreateTask } from "@/hooks/useSecretary";
import { findPatientCandidates, type PatientCandidate } from "@/lib/api/secretary";
import { previewDue } from "@/lib/domain/secretary";
import { todayIsoBR } from "@/lib/domain/stockMoves";
import { parseTaskPhrase, type PhraseResult } from "@/lib/domain/taskPhrase";

type Lookup = { state: "none" } | { state: "loading" } | { state: "done"; items: PatientCandidate[] } | { state: "error" };

export function NewTaskBox({ clinicId }: { clinicId: string }) {
  const create = useCreateTask();
  const [phrase, setPhrase] = useState("");
  const [parsed, setParsed] = useState<PhraseResult | null>(null);
  const [title, setTitle] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [query, setQuery] = useState<string | null>(null);
  const [lookup, setLookup] = useState<Lookup>({ state: "none" });
  const [patientId, setPatientId] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!query) { setLookup({ state: "none" }); return; }
    let alive = true;
    setLookup({ state: "loading" });
    findPatientCandidates(clinicId, query)
      .then((items) => {
        if (!alive) return;
        setLookup({ state: "done", items });
        setPatientId(items.length === 1 ? items[0].id : null);
      })
      .catch(() => alive && setLookup({ state: "error" }));
    return () => { alive = false; };
  }, [clinicId, query]);

  const reset = () => { setPhrase(""); setParsed(null); setTitle(""); setDueOn(""); setQuery(null); setPatientId(null); setManual(""); setError(null); };

  const understand = () => {
    const r = parseTaskPhrase(phrase, todayIsoBR());
    setError(null);
    if (!r.title) { setParsed(null); setError("Escreva a tarefa, por exemplo: ligar para Mariana amanhã."); return; }
    setParsed(r); setTitle(r.title); setDueOn(r.dueOn ?? ""); setPatientId(null); setManual(""); setQuery(r.patientQuery);
  };

  const items = lookup.state === "done" ? lookup.items : [];
  const needsChoice = lookup.state === "done" && items.length > 1 && !patientId;
  const canSave = Boolean(parsed) && title.trim().length > 0 && lookup.state !== "loading" && !needsChoice && !create.isPending;

  const save = () => {
    if (!parsed || !canSave) return;
    setError(null);
    create
      .mutateAsync({ clinicId, title: title.trim(), patientId, dueOn: dueOn || null, phrase: phrase.trim() || null })
      .then(reset)
      .catch(() => setError("Não foi possível salvar a tarefa. Tente novamente."));
  };

  return (
    <div className="min-w-0 space-y-3 rounded-md border border-dashed p-3" data-testid="nova-tarefa">
      <form className="flex min-w-0 flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); understand(); }}>
        <div className="min-w-0 flex-1 basis-56 space-y-1">
          <Label htmlFor="nova-tarefa-frase">Nova tarefa</Label>
          <Input id="nova-tarefa-frase" value={phrase} maxLength={200} placeholder="ex.: ligar para Mariana amanhã" onChange={(e) => setPhrase(e.target.value)} />
        </div>
        <Button type="submit" variant="outline" disabled={!phrase.trim()}>
          <Plus className="h-4 w-4" aria-hidden />
          Ver prévia
        </Button>
      </form>

      {parsed ? (
        <div className="min-w-0 space-y-3 rounded-md bg-muted/40 p-3" data-testid="nova-tarefa-previa">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Prévia — confira antes de salvar</p>
          <div className="space-y-1">
            <Label htmlFor="nova-tarefa-titulo">Título</Label>
            <Input id="nova-tarefa-titulo" value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="nova-tarefa-prazo">Prazo</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input id="nova-tarefa-prazo" type="date" className="w-auto max-w-full" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
              <span className="min-w-0 break-words text-sm text-muted-foreground">{dueOn === (parsed.dueOn ?? "") ? previewDue(parsed.dueOn, parsed.dueLabel) : previewDue(dueOn || null, null)}</span>
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium text-foreground">Paciente</p>
            {lookup.state === "loading" ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Procurando “{query}”…</p>
            ) : lookup.state === "error" ? (
              <p className="text-sm text-destructive" role="alert">Não foi possível procurar o paciente. A tarefa pode ser salva sem paciente.</p>
            ) : !query ? (
              <p className="text-sm text-muted-foreground">Nenhum paciente na frase — a tarefa fica da clínica.</p>
            ) : items.length === 0 ? (
              <p className="text-sm text-muted-foreground">Não achei paciente com “{query}”. Busque outro nome abaixo ou salve sem paciente.</p>
            ) : items.length === 1 ? (
              <p className="break-words text-sm text-foreground">{items[0].full_name}</p>
            ) : (
              <fieldset className="space-y-1">
                <legend className="text-sm text-muted-foreground">Mais de um paciente com “{query}”. Qual deles?</legend>
                {items.map((c) => (
                  <label key={c.id} className="flex min-w-0 items-center gap-2 text-sm">
                    <input type="radio" name="nova-tarefa-paciente" checked={patientId === c.id} onChange={() => setPatientId(c.id)} />
                    <span className="min-w-0 break-words">{c.full_name}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Input aria-label="Buscar outro paciente" className="min-w-0 flex-1 basis-40" placeholder="Buscar outro paciente" value={manual} onChange={(e) => setManual(e.target.value)} />
              <Button type="button" size="sm" variant="outline" disabled={manual.trim().length < 2} onClick={() => { setPatientId(null); setQuery(manual.trim()); }}>Buscar</Button>
              {patientId || query ? <Button type="button" size="sm" variant="ghost" onClick={() => { setQuery(null); setPatientId(null); }}>Sem paciente</Button> : null}
            </div>
          </div>
          {needsChoice ? <p className="text-sm font-medium text-foreground" role="status">Escolha o paciente para salvar.</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={save} disabled={!canSave}>
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              Salvar tarefa
            </Button>
            <Button type="button" variant="ghost" onClick={reset}>Cancelar</Button>
          </div>
        </div>
      ) : null}
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
    </div>
  );
}
