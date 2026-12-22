// Blocos de exames salvos (#3428 C09): um toque marca o conjunto; o exame um a um continua logo abaixo. Também inclui exame avulso e salva o que está marcado.
import { useState } from "react";
import { Archive, Layers, Loader2, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useArchiveExamPack, useExamPacks, useSaveExamPack } from "@/hooks/useExamPacks";
import { addLoose, applyPack, packItems, selectionFits, type Selection } from "@/lib/domain/examPack";
import { examErrorMessage, MAX_BLOCKS } from "@/lib/domain/examRequest";
import { cleanLabName, LAB_NAME_MAX } from "@/lib/domain/labExamCatalog";

const TOO_MANY = `O pedido passa de ${MAX_BLOCKS} exames. Tire algum ou divida em dois pedidos.`;

export function ExamPackBar({ value, titles, available, onChange }: { value: Selection; titles: string[]; available: ReadonlySet<string>; onChange: (s: Selection) => void }) {
  const packs = useExamPacks();
  const save = useSaveExamPack();
  const archive = useArchiveExamPack();
  const [loose, setLoose] = useState("");
  const [name, setName] = useState("");
  const [archived, setArchived] = useState<{ id: string; title: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const total = value.templates.length + value.labs.length + value.loose.length;

  function put(next: Selection, ok: string | null) {
    if (!selectionFits(next)) { setMsg({ ok: false, text: TOO_MANY }); return false; }
    onChange(next); setMsg(ok ? { ok: true, text: ok } : null);
    return true;
  }
  function includeLoose() {
    const r = addLoose(value.loose, loose, titles);
    if (r.error) { setMsg({ ok: false, text: r.error }); return; }
    if (put({ ...value, loose: r.next }, null)) setLoose("");
  }
  async function savePack() {
    const title = cleanLabName(name);
    if (!title) { setMsg({ ok: false, text: "Dê um nome ao bloco." }); return; }
    try { await save.mutateAsync({ title, items: packItems(value) }); setName(""); setMsg({ ok: true, text: `Bloco “${title}” salvo em «Meus blocos».` }); }
    catch (e) { setMsg({ ok: false, text: examErrorMessage(e).replace("um modelo com esse nome", "um bloco com esse nome") }); }
  }
  async function setPackArchived(p: { id: string; title: string }, on: boolean) {
    try { await archive.mutateAsync({ id: p.id, archived: on }); setArchived(on ? p : null); setMsg({ ok: true, text: on ? `Bloco “${p.title}” arquivado.` : `Bloco “${p.title}” restaurado.` }); }
    catch (e) { setMsg({ ok: false, text: examErrorMessage(e) }); }
  }

  return (
    <div className="min-w-0 space-y-3">
      {(packs.data ?? []).length > 0 ? (
        <section aria-label="Meus blocos" className="min-w-0 space-y-2">
          <h3 className="text-sm font-semibold">Meus blocos</h3>
          <ul className="flex min-w-0 flex-wrap gap-2">
            {(packs.data ?? []).map((p) => (
              <li key={p.id} className="flex min-w-0 max-w-full items-stretch overflow-hidden rounded-md border">
                <button type="button" className="flex min-h-10 min-w-0 items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => { const r = applyPack(value, p.items, available); put(r.next, r.missing ? `“${p.title}” marcado. ${r.missing} ${r.missing === 1 ? "modelo não existe mais e ficou" : "modelos não existem mais e ficaram"} de fora.` : `“${p.title}” marcado.`); }}>
                  <Layers className="h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0 break-words">{p.title}</span><span className="text-xs text-muted-foreground">({p.items.length})</span>
                </button>
                {p.can_edit ? <button type="button" aria-label={`Arquivar bloco ${p.title}`} disabled={archive.isPending} className="flex min-h-10 w-10 shrink-0 items-center justify-center border-l text-muted-foreground hover:text-destructive" onClick={() => void setPackArchived(p, true)}><Archive className="h-4 w-4" aria-hidden /></button> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {packs.isError ? <p className="text-sm text-destructive" role="alert">Não foi possível carregar seus blocos. <button type="button" className="underline" onClick={() => void packs.refetch()}>Tentar de novo</button></p> : null}

      <div className="flex min-w-0 flex-wrap gap-2">
        <Input aria-label="Exame avulso" className="min-w-0 flex-1 basis-48" placeholder="Outro exame (ex.: Tomografia de tórax)" maxLength={LAB_NAME_MAX} value={loose} onChange={(e) => setLoose(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); includeLoose(); } }} />
        <Button type="button" variant="outline" className="min-h-10" disabled={!loose.trim()} onClick={includeLoose}><Plus className="h-4 w-4" aria-hidden /> Incluir exame</Button>
      </div>
      {value.loose.length > 0 ? (
        <ul aria-label="Exames avulsos" className="flex min-w-0 flex-wrap gap-2">
          {value.loose.map((n) => (
            <li key={n} className="flex min-w-0 max-w-full items-center rounded-full border bg-background pl-3 text-sm"><span className="min-w-0 break-words py-1">{n}</span>
              <button type="button" aria-label={`Remover ${n}`} className="flex h-10 w-10 shrink-0 items-center justify-center text-muted-foreground hover:text-destructive" onClick={() => { setMsg(null); onChange({ ...value, loose: value.loose.filter((x) => x !== n) }); }}><X className="h-4 w-4" aria-hidden /></button></li>
          ))}
        </ul>
      ) : null}

      {total > 1 ? (
        <div className="flex min-w-0 flex-wrap gap-2 rounded-md border bg-muted/30 p-3">
          <Input aria-label="Nome do bloco" className="min-w-0 flex-1 basis-48" placeholder="Nome do bloco (ex.: Check-up)" maxLength={LAB_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void savePack(); } }} />
          <Button type="button" variant="outline" className="min-h-10" disabled={save.isPending} onClick={() => void savePack()}>{save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Layers className="h-4 w-4" aria-hidden />} Salvar os {total} como bloco</Button>
        </div>
      ) : null}
      {msg ? <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-muted-foreground" : "text-destructive"}`}>{msg.text} {archived && msg.ok ? <button type="button" className="underline" onClick={() => void setPackArchived(archived, false)}>Desfazer</button> : null}</p> : null}
    </div>
  );
}
