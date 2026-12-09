// Aba «Exames laboratoriais» do pedido de exames (#2684): marcar exame com um toque, favoritar com a estrela, aplicar um grupo (protocolo) salvo
// e salvar os marcados como grupo. Os marcados ficam no diálogo; «Adicionar ao pedido» cria/atualiza o bloco «Exames laboratoriais».
import { useState } from "react";
import { Check, Loader2, Plus, Search, Star, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useExamTemplates, useSaveExamTemplate } from "@/hooks/useExamTemplates";
import { useLabFavorites, useToggleLabFavorite } from "@/hooks/useLabFavorites";
import { examErrorMessage } from "@/lib/domain/examRequest";
import {
  addAllLabs, cleanLabName, groupLabExams, hasLab, LAB_CATALOG, LAB_GROUP_MARK, isLabGroup, labBaseJustification, labRequestsText, labTextFits, LAB_NAME_MAX, parseLabRequests, searchLabExams, sameLab, toggleLab,
} from "@/lib/domain/labExamCatalog";

/** Um exame: botão que marca/desmarca (alvo ≥ 40 px, quebra linha) + estrela de favorito. */
function ExamRow({ name, on, fav, onToggle, onFav }: { name: string; on: boolean; fav: boolean; onToggle: () => void; onFav: () => void }) {
  return (
    <div className={`flex min-w-0 items-stretch overflow-hidden rounded-md border ${on ? "border-primary bg-primary/10" : "bg-background"}`}>
      <button type="button" aria-pressed={on} onClick={onToggle}
        className="flex min-h-10 min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span aria-hidden className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border ${on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40"}`}>{on ? <Check className="h-3 w-3" /> : null}</span>
        <span className="min-w-0 break-words">{name}</span>
      </button>
      <button type="button" aria-pressed={fav} aria-label={fav ? `Tirar dos favoritos ${name}` : `Favoritar ${name}`} onClick={onFav}
        className="flex min-h-10 w-10 shrink-0 items-center justify-center border-l text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Star className={`h-4 w-4 ${fav ? "fill-warning text-warning" : ""}`} aria-hidden />
      </button>
    </div>
  );
}

export function ExamLabPicker({ picked, onChange, added, onAdd }: { picked: string[]; onChange: (p: string[]) => void; added: string[] | null; onAdd: () => void }) {
  const favQ = useLabFavorites();
  const tplQ = useExamTemplates(false);
  const toggleFav = useToggleLabFavorite();
  const save = useSaveExamTemplate();
  const [search, setSearch] = useState("");
  const [groupName, setGroupName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const favs = favQ.data ?? [];
  const groups = (tplQ.data ?? []).filter(isLabGroup);
  const q = search.trim();
  const catalog = searchLabExams(q);
  const favRows = q ? favs.filter((f) => searchLabExams(q, [{ name: f, group: "Hematologia", terms: "" }]).length > 0) : favs;
  const groupRows = q ? groups.filter((t) => searchLabExams(q, [{ name: t.title, group: "Hematologia", terms: t.requests }]).length > 0) : groups;
  const catalogNames = new Set(LAB_CATALOG.map((e) => e.name));
  const typed = picked.filter((p) => !catalogNames.has(p) && !hasLab(favs, p));
  const exact = catalog.some((e) => sameLab(e.name, q)) || picked.some((p) => sameLab(p, q)) || favs.some((p) => sameLab(p, q));

  function setPicked(next: string[]) {
    if (!labTextFits(next)) { setMsg({ ok: false, text: "O pedido ficou grande demais. Tire alguns exames ou divida em dois pedidos." }); return; }
    setMsg(null); onChange(next);
  }
  const toggle = (name: string) => setPicked(toggleLab(picked, name));
  const fav = (name: string) => toggleFav.mutate(name, { onError: () => setMsg({ ok: false, text: "Não consegui atualizar os favoritos agora. Tente de novo." }) });
  const row = (name: string, key: string) => <ExamRow key={key} name={name} on={hasLab(picked, name)} fav={hasLab(favs, name)} onToggle={() => toggle(name)} onFav={() => fav(name)} />;

  function addTyped() {
    const n = cleanLabName(search);
    if (!n) return;
    setPicked(hasLab(picked, n) ? picked : [...picked, n]);
    setSearch("");
  }
  async function saveGroup() {
    const title = cleanLabName(groupName);
    if (!title) { setMsg({ ok: false, text: "Dê um nome ao grupo." }); return; }
    if (picked.length === 0) return;
    setMsg(null);
    try {
      await save.mutateAsync({ id: null, scope: "personal", title, requests: labRequestsText(picked), evaluates: LAB_GROUP_MARK, base: labBaseJustification(picked.length), cids: [], orientations: [] });
      setMsg({ ok: true, text: `Grupo “${title}” salvo. Ele aparece em «Meus grupos» e em Modelos.` });
      setGroupName("");
    } catch (e) { setMsg({ ok: false, text: examErrorMessage(e) }); }
  }

  const changed = added === null || labRequestsText(added) !== labRequestsText(picked);
  return (
    <div className="min-w-0 space-y-4">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input aria-label="Buscar exame laboratorial" className="pl-9" placeholder="Buscar: TSH, cálcio, TGP…" value={search}
          onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (q && !exact) addTyped(); else if (q && catalog.length === 1 && catalog[0]) { toggle(catalog[0].name); setSearch(""); } } }} />
      </div>
      {q && !exact ? (
        <Button type="button" variant="outline" className="h-auto min-h-10 w-full justify-start whitespace-normal text-left" onClick={addTyped}><Plus className="h-4 w-4" aria-hidden /> Adicionar “{cleanLabName(search).slice(0, LAB_NAME_MAX)}” ao pedido</Button>
      ) : null}

      {picked.length > 0 ? (
        <section aria-label="Marcados" className="min-w-0 space-y-2 rounded-md border bg-muted/30 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold" aria-live="polite">{picked.length} {picked.length === 1 ? "exame marcado" : "exames marcados"}</h3>
            <Button type="button" size="sm" variant="ghost" className="min-h-10 text-muted-foreground" onClick={() => { setMsg(null); onChange([]); }}>Limpar</Button>
          </div>
          <ul className="flex max-h-[5.75rem] min-w-0 flex-wrap gap-2 overflow-y-auto sm:max-h-none sm:overflow-visible" aria-label="Exames marcados">
            {picked.map((p) => (
              <li key={p} className="flex min-w-0 max-w-full items-center rounded-full border bg-background pl-3 text-sm">
                <span className="min-w-0 break-words py-1">{p}</span>
                <button type="button" aria-label={`Remover ${p}`} className="flex h-10 w-10 shrink-0 items-center justify-center text-muted-foreground hover:text-destructive" onClick={() => toggle(p)}><X className="h-4 w-4" aria-hidden /></button>
              </li>
            ))}
          </ul>
          <div className="flex min-w-0 flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1 basis-48">
              <Input aria-label="Nome do grupo" placeholder="Nome do grupo (ex.: Tireoide)" maxLength={LAB_NAME_MAX} value={groupName} onChange={(e) => setGroupName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void saveGroup(); } }} />
            </div>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={() => void saveGroup()}>{save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Salvar como meu grupo</Button>
          </div>
        </section>
      ) : null}
      {msg ? <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-success" : "text-destructive"}`}>{msg.text}</p> : null}

      {groupRows.length > 0 ? (
        <section aria-label="Meus grupos" className="min-w-0 space-y-2">
          <h3 className="text-sm font-semibold">Meus grupos</h3>
          <div className="flex flex-wrap gap-2">
            {groupRows.map((t) => {
              const names = parseLabRequests(t.requests);
              return <Button key={t.id} type="button" variant="outline" className="h-auto min-h-10 max-w-full whitespace-normal text-left" title={names.join("; ")} onClick={() => setPicked(addAllLabs(picked, names))}>{t.title} <span className="text-xs text-muted-foreground">({names.length})</span></Button>;
            })}
          </div>
        </section>
      ) : null}

      {favRows.length > 0 ? (
        <section aria-label="Favoritos" className="min-w-0 space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Star className="h-4 w-4 fill-warning text-warning" aria-hidden /> Favoritos</h3>
          <div className="grid min-w-0 gap-2 sm:grid-cols-2">{favRows.map((f) => row(f, `f-${f}`))}</div>
        </section>
      ) : !q && !favQ.isLoading ? <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Toque na estrela de um exame para guardá-lo aqui nos seus favoritos.</p> : null}
      {favQ.isError ? <p className="text-sm text-destructive" role="alert">Não foi possível carregar seus favoritos. <button type="button" className="underline" onClick={() => void favQ.refetch()}>Tentar de novo</button></p> : null}

      {typed.length > 0 ? (
        <section aria-label="Digitados por você" className="min-w-0 space-y-2">
          <h3 className="text-sm font-semibold">Digitados por você</h3>
          <div className="grid min-w-0 gap-2 sm:grid-cols-2">{typed.map((t) => row(t, `t-${t}`))}</div>
        </section>
      ) : null}

      {groupLabExams(catalog).map(({ group, items }) => (
        <section key={group} aria-label={group} className="min-w-0 space-y-2">
          <h3 className="text-sm font-semibold">{group}</h3>
          <div className="grid min-w-0 gap-2 sm:grid-cols-2">{items.map((e) => row(e.name, `${group}-${e.name}`))}</div>
        </section>
      ))}
      {catalog.length === 0 && !q ? null : catalog.length === 0 ? <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Nenhum exame com “{q}” no catálogo. Aperte Enter para adicionar do seu jeito.</p> : null}

      <div className="sticky bottom-0 -mx-1 flex items-center justify-between gap-2 border-t bg-background px-1 py-2">
        <span className="min-w-0 text-xs text-muted-foreground sm:text-sm" aria-live="polite">{added ? `No pedido: ${added.length} ${added.length === 1 ? "exame laboratorial" : "exames laboratoriais"}.` : "Ainda não está no pedido."}</span>
        <Button type="button" className="shrink-0" disabled={picked.length === 0 ? added === null : added !== null && !changed} onClick={onAdd}>{picked.length === 0 && added ? "Tirar do pedido" : added ? "Atualizar no pedido" : "Adicionar ao pedido"}</Button>
      </div>
    </div>
  );
}
