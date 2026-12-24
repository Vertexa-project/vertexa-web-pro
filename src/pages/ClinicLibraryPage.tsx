// Configurações › Cartilhas e documentos (#3428 C25): dados da clínica, texto das cartilhas e PDFs próprios, que saem com a marca dela.
import { useEffect, useRef, useState } from "react";
import { Archive, Eye, FileText, Loader2, Pencil, RotateCcw, ShieldAlert, Upload } from "lucide-react";

import { BookletProfileCard } from "@/components/documents/BookletProfileCard";
import { GuideTextDialog } from "@/components/documents/GuideTextDialog";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBookletProfile, useClinicLibraryMutations, useGuideModelsFull, useLibraryDocs } from "@/hooks/useClinicLibrary";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useTemplatesAccess } from "@/hooks/useTemplatesAccess";
import { LIBRARY_CATEGORY, type GuideModelRow, type LibraryCategory, type LibraryDoc } from "@/lib/api/clinicLibrary";

const TITLE = "Cartilhas e documentos";
const MAX = 15 * 1024 * 1024;
const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export function ClinicLibraryPage() {
  const access = useTemplatesAccess();
  const clinicId = useCurrentProfessional().data?.clinicId ?? null;
  if (access.isLoading || (access.canOpen && !clinicId)) return <div className="space-y-6"><PageHeader title={TITLE} /><Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Verificando suas permissões…</CardContent></Card></div>;
  if (!access.canOpen) return <div className="space-y-6"><PageHeader title={TITLE} /><Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><ShieldAlert className="h-5 w-5 shrink-0" aria-hidden /> A biblioteca é da equipe clínica.</CardContent></Card></div>;
  return (
    <div className="space-y-6">
      <PageHeader title={TITLE} description="Para enviar a um paciente, abra a ficha dele, em Documentos." />
      <Docs clinicId={clinicId!} canEdit={access.canInstitutional} />
      <Guides clinicId={clinicId!} canEdit={access.canInstitutional} />
      <BookletProfileCard clinicId={clinicId!} canEdit={access.canInstitutional} />
    </div>
  );
}

function Docs({ clinicId, canEdit }: { clinicId: string; canEdit: boolean }) {
  const [archived, setArchived] = useState(false);
  const q = useLibraryDocs(clinicId, archived);
  const profile = useBookletProfile(clinicId);
  const { add, archive } = useClinicLibraryMutations(clinicId);
  const input = useRef<HTMLInputElement>(null);
  const [pick, setPick] = useState<{ file: File; pages: number; title: string; category: LibraryCategory } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ error: boolean; text: string } | null>(null);
  const fail = (text: string) => setMsg({ error: true, text });
  // deixa o gerador de PDF pronto, para "Ver" não esperar por ele
  useEffect(() => { const id = window.setTimeout(() => { void import("@/lib/pdf/generateLibraryDocPdf").then((m) => m.warmLibraryPdf()).catch(() => undefined); }, 400); return () => window.clearTimeout(id); }, []);

  async function choose(file: File | undefined) {
    setMsg(null);
    if (!file) return;
    if (file.type !== "application/pdf") return fail("Envie um arquivo PDF. Word pode ser salvo como PDF antes.");
    if (file.size > MAX) return fail("O arquivo passa de 15 MB.");
    setBusy("read");
    try {
      const { countPdfPages, MAX_LIBRARY_PAGES } = await import("@/lib/pdf/generateLibraryDocPdf");
      const pages = await countPdfPages(file);
      if (pages > MAX_LIBRARY_PAGES) fail(`O arquivo tem ${pages} páginas; o limite é ${MAX_LIBRARY_PAGES}.`);
      else setPick({ file, pages, title: file.name.replace(/\.pdf$/i, "").replace(/[-_]+/g, " ").trim().slice(0, 120), category: "orientacao" });
    } catch { fail("Não foi possível abrir este PDF. Ele pode ter senha ou estar danificado."); }
    setBusy(null);
  }
  function save() {
    if (!pick) return;
    add.mutate({ ...pick, title: pick.title.trim() }, { onSuccess: () => { setPick(null); setMsg({ error: false, text: "Documento na biblioteca." }); }, onError: () => { setPick(null); fail("Não foi possível guardar o documento. Tente de novo."); } });
  }
  async function view(d: LibraryDoc) {
    setBusy(d.id); setMsg(null);
    const win = window.open("about:blank", "_blank");
    try {
      const { buildLibraryDocPdf } = await import("@/lib/pdf/generateLibraryDocPdf");
      const url = URL.createObjectURL(await buildLibraryDocPdf(d, profile.data ?? null));
      if (win) win.location.href = url; else window.location.href = url;
    } catch { win?.close(); fail("Não foi possível montar o documento. Tente de novo."); }
    setBusy(null);
  }
  const rows = q.data ?? [];
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="min-w-0 space-y-1.5"><CardTitle className="text-base">Documentos da clínica</CardTitle><CardDescription>Orientações, protocolos e termos em PDF. Saem com capa, logo e rodapé da clínica.</CardDescription></div>
        {canEdit ? <Button type="button" size="sm" disabled={busy !== null} onClick={() => input.current?.click()}><Upload aria-hidden /> {busy === "read" ? "Lendo…" : "Subir PDF"}</Button> : null}
        <input ref={input} type="file" accept="application/pdf" className="hidden" aria-label="Escolher PDF" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void choose(f); }} />
      </CardHeader>
      <CardContent className="space-y-3">
        {msg ? <p role={msg.error ? "alert" : "status"} className={msg.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{msg.text}</p> : null}
        {q.isLoading ? <p role="status" className="text-sm text-muted-foreground">Carregando…</p> : q.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar. <button type="button" className="underline" onClick={() => void q.refetch()}>Tentar de novo</button></p> : rows.length === 0 ? <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Nenhum documento ainda.</p> : (
          <ul className="divide-y rounded-md border" aria-label="Documentos da clínica">
            {rows.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 p-3">
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1 basis-40"><p className="break-words text-sm font-medium">{d.title} {d.archived_at ? <Badge tone="muted">Arquivado</Badge> : null}</p><p className="text-xs text-muted-foreground">{LIBRARY_CATEGORY[d.category]} · {d.pages} {d.pages === 1 ? "página" : "páginas"} · {day(d.created_at)}</p></div>
                <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => void view(d)} aria-label={`Ver ${d.title}`}>{busy === d.id ? <Loader2 className="animate-spin" aria-hidden /> : <Eye aria-hidden />} Ver</Button>
                {canEdit ? <Button type="button" size="sm" variant="ghost" disabled={archive.isPending} aria-label={`${d.archived_at ? "Restaurar" : "Arquivar"} ${d.title}`} onClick={() => { setMsg(null); archive.mutate({ id: d.id, archived: !d.archived_at }, { onSuccess: () => setMsg({ error: false, text: d.archived_at ? "Documento restaurado." : "Documento arquivado. O que já foi enviado continua com o paciente." }), onError: () => fail("Não foi possível mudar. Tente de novo.") }); }}>{d.archived_at ? <RotateCcw aria-hidden /> : <Archive aria-hidden />} {d.archived_at ? "Restaurar" : "Arquivar"}</Button> : null}
              </li>
            ))}
          </ul>
        )}
        <label className="flex min-h-6 items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" className="h-4 w-4" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Mostrar arquivados</label>
      </CardContent>
      <Dialog open={pick !== null} onOpenChange={(o) => { if (!o && !add.isPending) setPick(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Novo documento</DialogTitle><DialogDescription>{pick ? `${pick.file.name}, ${pick.pages} ${pick.pages === 1 ? "página" : "páginas"}. Não suba documento com dado de paciente: ele fica para todos.` : ""}</DialogDescription></DialogHeader>
          <DialogBody className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="lib-title">Título</Label><Input id="lib-title" maxLength={120} value={pick?.title ?? ""} onChange={(e) => setPick((p) => p && { ...p, title: e.target.value })} /></div>
            <div className="space-y-1.5"><Label htmlFor="lib-cat">Tipo</Label>
              <Select value={pick?.category ?? "orientacao"} onValueChange={(v) => setPick((p) => p && { ...p, category: v as LibraryCategory })}><SelectTrigger id="lib-cat" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(LIBRARY_CATEGORY).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></div>
          </DialogBody>
          <DialogFooter><Button type="button" variant="outline" disabled={add.isPending} onClick={() => setPick(null)}>Cancelar</Button><Button type="button" disabled={add.isPending || (pick?.title.trim().length ?? 0) < 2} onClick={save}>{add.isPending ? "Guardando…" : "Guardar"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function Guides({ clinicId, canEdit }: { clinicId: string; canEdit: boolean }) {
  const q = useGuideModelsFull(clinicId);
  const { restore } = useClinicLibraryMutations(clinicId);
  const [open, setOpen] = useState<GuideModelRow | null>(null);
  const [msg, setMsg] = useState<{ error: boolean; text: string } | null>(null);
  if (!q.data?.length) return null; // a clínica que não tem cartilha não vê o bloco
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Cartilhas</CardTitle><CardDescription>Cada cartilha é montada na ficha do paciente, com a página “Meu plano” revisada por você.</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        {msg ? <p role={msg.error ? "alert" : "status"} className={msg.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{msg.text}</p> : null}
        <ul className="divide-y rounded-md border" aria-label="Cartilhas">
          {q.data.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1 basis-48"><p className="text-sm font-medium">{g.content.modelo.titulo} {g.content.personalizado ? <Badge tone="info">Texto personalizado</Badge> : null}</p><p className="text-xs text-muted-foreground">{g.name} · {g.content.secoes.length} páginas{g.content.personalizado ? ` · mudado em ${day(g.content.personalizado.em)}${g.content.personalizado.por ? ` por ${g.content.personalizado.por}` : ""}` : ""}</p></div>
              {canEdit ? <Button type="button" size="sm" variant="outline" onClick={() => { setMsg(null); setOpen(g); }}><Pencil aria-hidden /> Personalizar texto</Button> : null}
              {canEdit && g.content.personalizado ? <Button type="button" size="sm" variant="ghost" disabled={restore.isPending} onClick={() => { if (window.confirm("Voltar ao texto original? As cartilhas já montadas não mudam.")) restore.mutate(g.model_key, { onSuccess: () => setMsg({ error: false, text: "Texto original de volta." }), onError: () => setMsg({ error: true, text: "Não foi possível voltar. Tente de novo." }) }); }}><RotateCcw aria-hidden /> Texto original</Button> : null}
            </li>
          ))}
        </ul>
      </CardContent>
      {open ? <GuideTextDialog clinicId={clinicId} model={open} onClose={(saved) => { setOpen(null); if (saved) setMsg({ error: false, text: "Texto salvo. Vale para as próximas cartilhas." }); }} /> : null}
    </Card>
  );
}
