// Busca única do pedido (#3428 C09): modelos, grupos, laboratoriais, blocos salvos e exame avulso no mesmo campo, sem trocar de aba.
import { useState } from "react";
import { Check, Layers, Plus, Search } from "lucide-react";

import { ExamRow } from "@/components/exams/ExamLabPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useExamPacks } from "@/hooks/useExamPacks";
import { useExamTemplates } from "@/hooks/useExamTemplates";
import { useLabFavorites, useToggleLabFavorite } from "@/hooks/useLabFavorites";
import { addLoose, applyPack, selectionFits, type PackItem, type Selection } from "@/lib/domain/examPack";
import { matchesSearch, MAX_BLOCKS } from "@/lib/domain/examRequest";
import { addAllLabs, cleanLabName, hasLab, isLabGroup, labTextFits, parseLabRequests, sameLab, searchLabExams, toggleLab } from "@/lib/domain/labExamCatalog";

export function ExamSearch({ query, onQuery, value, onChange }: { query: string; onQuery: (q: string) => void; value: Selection; onChange: (s: Selection) => void }) {
  const templates = useExamTemplates(false);
  const packs = useExamPacks();
  const favs = useLabFavorites().data ?? [];
  const toggleFav = useToggleLabFavorite();
  const [msg, setMsg] = useState<string | null>(null);
  const q = query.trim();
  const all = templates.data ?? [];
  const available = new Set(all.map((t) => t.id));

  function put(next: Selection) {
    if (!selectionFits(next)) { setMsg(labTextFits(next.labs) ? `O pedido passa de ${MAX_BLOCKS} exames. Tire algum ou divida em dois pedidos.` : "O pedido ficou grande demais. Tire alguns exames ou divida em dois pedidos."); return false; }
    setMsg(null); onChange(next);
    return true;
  }
  const addPack = (items: readonly PackItem[]) => put(applyPack(value, items, available).next);
  const found = q ? all.filter((t) => matchesSearch(t, q)) : [];
  const groups = found.filter(isLabGroup);
  const models = found.filter((t) => !isLabGroup(t));
  const blocks = q ? (packs.data ?? []).filter((p) => matchesSearch({ title: p.title, requests: p.items.map((i) => (i.kind === "modelo" ? all.find((t) => t.id === i.template_id)?.title ?? "" : i.name)).join(" "), evaluates: null }, q)) : [];
  const labs = q ? searchLabExams(q) : [];
  const typed = cleanLabName(query);
  const exact = labs.some((e) => sameLab(e.name, q)) || models.some((t) => sameLab(t.title, q));

  function addTypedLab() {
    if (put({ ...value, labs: addAllLabs(value.labs, [typed]) })) onQuery("");
  }
  function addTypedLoose() {
    const r = addLoose(value.loose, query, all.filter((t) => value.templates.includes(t.id)).map((t) => t.title));
    if (r.error) { setMsg(r.error); return; }
    if (put({ ...value, loose: r.next })) onQuery("");
  }
  function onEnter() {
    if (!q) return;
    if (labs.length === 1 && labs[0]) { if (put({ ...value, labs: toggleLab(value.labs, labs[0].name) })) onQuery(""); }
    else if (!labs.length && !found.length && !blocks.length) addTypedLab();
  }
  const pick = (key: string, label: string, hint: string, on: boolean, onClick: () => void) => (
    <li key={key}>
      <button type="button" aria-pressed={on} onClick={onClick} className={`flex min-h-10 w-full min-w-0 items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? "bg-primary/10" : ""}`}>
        {on ? <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden /> : <Plus className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
        <span className="min-w-0 flex-1 break-words">{label}</span><span className="shrink-0 text-xs text-muted-foreground">{hint}</span>
      </button>
    </li>
  );

  return (
    <div className="min-w-0 space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input aria-label="Buscar exame, modelo ou bloco" className="pl-9" placeholder="Buscar exame, modelo ou bloco…" value={query}
          onChange={(e) => { setMsg(null); onQuery(e.target.value); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onEnter(); } }} />
      </div>
      {msg ? <p className="text-sm text-destructive" role="alert">{msg}</p> : null}
      {q ? (
        <section aria-label="Resultados da busca" className="min-w-0 space-y-2">
          {blocks.length + models.length + groups.length > 0 ? (
            <ul className="min-w-0 divide-y overflow-hidden rounded-md border">
              {blocks.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => addPack(p.items)} className="flex min-h-10 w-full min-w-0 items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Layers className="h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0 flex-1 break-words">{p.title}</span><span className="shrink-0 text-xs text-muted-foreground">Bloco</span>
                  </button>
                </li>
              ))}
              {models.map((t) => {
                const on = value.templates.includes(t.id);
                return pick(t.id, t.title, "Modelo", on, () => put({ ...value, templates: on ? value.templates.filter((i) => i !== t.id) : [...value.templates, t.id] }));
              })}
              {groups.map((t) => {
                const names = parseLabRequests(t.requests);
                const on = names.every((n) => hasLab(value.labs, n));
                return pick(t.id, t.title, "Grupo", on, () => put({ ...value, labs: addAllLabs(value.labs, names) }));
              })}
            </ul>
          ) : null}
          {labs.length > 0 ? (
            <div className="grid min-w-0 gap-2 sm:grid-cols-2">
              {labs.map((e) => <ExamRow key={e.name} name={e.name} on={hasLab(value.labs, e.name)} fav={hasLab(favs, e.name)} onToggle={() => put({ ...value, labs: toggleLab(value.labs, e.name) })} onFav={() => toggleFav.mutate(e.name)} />)}
            </div>
          ) : null}
          {!exact && typed ? (
            <div className="flex min-w-0 flex-wrap gap-2">
              <Button type="button" variant="outline" className="h-auto min-h-10 max-w-full whitespace-normal text-left" onClick={addTypedLoose}><Plus className="h-4 w-4" aria-hidden /> Incluir “{typed}” como exame avulso</Button>
              <Button type="button" variant="outline" className="h-auto min-h-10 max-w-full whitespace-normal text-left" onClick={addTypedLab}><Plus className="h-4 w-4" aria-hidden /> Incluir nos laboratoriais</Button>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
