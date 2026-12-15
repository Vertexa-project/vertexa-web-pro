import { useEffect, useState } from "react";
import { Archive, ArchiveRestore, Loader2, Megaphone, Pencil, Pin, PinOff, Plus } from "lucide-react";

import { ErrorState } from "@/components/feedback/ErrorState";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useCanManageNovidades } from "@/hooks/useCanManageNovidades";
import { useAnnouncementMutations, useAnnouncements } from "@/hooks/useNovidades";
import {
  announcementError, BODY_MAX, countAnnouncements, countsText, sortAnnouncements, TITLE_MAX, validateAnnouncement,
  type AnnouncementRow,
} from "@/lib/domain/novidades";

const fmt = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

interface FormProps { open: boolean; editing: AnnouncementRow | null; busy: boolean; error: string | null; onClose: () => void; onSave: (v: { title: string; body: string; pinned: boolean }) => void }

function AnnouncementDialog({ open, editing, busy, error, onClose, onSave }: FormProps) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [pinned, setPinned] = useState(false);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!open) return;
    setTitle(editing?.title ?? ""); setBody(editing?.body ?? ""); setPinned(editing?.pinned ?? false); setTouched(false);
  }, [open, editing]);
  const errors = validateAnnouncement({ title, body, pinned });
  const submit = () => { setTouched(true); if (Object.keys(errors).length === 0) onSave({ title, body, pinned }); };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Editar aviso" : "Novo aviso"}</DialogTitle>
          <DialogDescription>O aviso aparece para os pacientes da sua clínica na aba Novidades do app.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="nv-title">Título</Label>
            <Input id="nv-title" value={title} maxLength={TITLE_MAX + 20} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Horário de atendimento no Natal" aria-invalid={touched && !!errors.title} />
            <p className={`text-xs ${title.trim().length > TITLE_MAX ? "text-destructive" : "text-muted-foreground"}`} data-testid="nv-title-count">{title.trim().length}/{TITLE_MAX}</p>
            {touched && errors.title ? <p className="text-sm text-destructive" role="alert">{errors.title}</p> : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="nv-body">Aviso</Label>
            <Textarea id="nv-body" rows={6} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Escreva o que os pacientes precisam saber." aria-invalid={touched && !!errors.body} />
            <p className={`text-xs ${body.trim().length > BODY_MAX ? "text-destructive" : "text-muted-foreground"}`} data-testid="nv-body-count">{body.trim().length}/{BODY_MAX}</p>
            {touched && errors.body ? <p className="text-sm text-destructive" role="alert">{errors.body}</p> : null}
          </div>
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-foreground">
            <input type="checkbox" className="h-4 w-4" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
            Fixar no topo das novidades
          </label>
          {error ? <p className="text-sm text-destructive" role="alert" data-testid="nv-error">{error}</p> : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button onClick={submit} disabled={busy} aria-busy={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {editing ? "Salvar" : "Publicar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Relacionamento › Novidades do app: a clínica publica avisos que aparecem na aba Novidades do app do paciente (fixados primeiro, depois os mais novos). */
export function NovidadesAppPage() {
  const { clinicId, isLoading: accessLoading, allowed } = useCanManageNovidades();
  const list = useAnnouncements(clinicId, allowed);
  const { create, update } = useAnnouncementMutations(clinicId);
  const [dialog, setDialog] = useState<{ editing: AnnouncementRow | null } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!accessLoading && !allowed) {
    return (
      <div className="space-y-6">
        <PageHeader title="Novidades do app" description="Avisos da clínica para os pacientes." />
        <p className="text-sm text-muted-foreground" role="note">Esta área é só para a equipe clínica e a gestão da clínica.</p>
      </div>
    );
  }

  const rows = sortAnnouncements(list.data ?? []);
  const counts = countAnnouncements(rows);

  const save = (v: { title: string; body: string; pinned: boolean }) => {
    setFormError(null); setNote(null); setError(null);
    const editing = dialog?.editing ?? null;
    const done = (msg: string) => () => { setDialog(null); setNote(msg); };
    const fail = (e: unknown) => setFormError(announcementError(e));
    if (editing) update.mutate({ id: editing.id, patch: v }, { onSuccess: done("Aviso salvo."), onError: fail });
    else create.mutate(v, { onSuccess: done("Aviso publicado. Os pacientes já podem ver na aba Novidades do app."), onError: fail });
  };
  const quick = (row: AnnouncementRow, patch: { pinned?: boolean; archived?: boolean }, msg: string) => {
    setNote(null); setError(null);
    update.mutate({ id: row.id, patch }, { onSuccess: () => setNote(msg), onError: (e) => setError(announcementError(e)) });
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Novidades do app" description="Avisos da clínica que aparecem na aba Novidades do app dos pacientes. O post «Aprenda a usar o app» já fica sempre no topo, sem você precisar fazer nada."
        actions={<Button onClick={() => { setFormError(null); setDialog({ editing: null }); }} disabled={accessLoading || !clinicId}><Plus className="h-4 w-4" aria-hidden /> Novo aviso</Button>} />

      {note && <p role="status" className="text-sm text-success" data-testid="nv-note">{note}</p>}
      {error && <p role="alert" className="text-sm text-destructive" data-testid="nv-page-error">{error}</p>}

      {accessLoading || list.isLoading ? (
        <div className="space-y-3" data-testid="nv-loading">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}</div>
      ) : list.isError ? (
        <ErrorState onRetry={() => list.refetch()} />
      ) : rows.length === 0 ? (
        <Card><CardContent className="flex flex-col items-center gap-2 py-10 text-center" data-testid="nv-empty">
          <Megaphone className="h-8 w-8 text-muted-foreground" aria-hidden />
          <p className="text-sm font-medium text-foreground">Nenhum aviso publicado ainda.</p>
          <p className="max-w-md text-sm text-muted-foreground">Publique um aviso e ele aparece na aba Novidades do app dos pacientes da sua clínica, logo abaixo do post «Aprenda a usar o app».</p>
        </CardContent></Card>
      ) : (
        <ul className="space-y-3" aria-label="Avisos da clínica" data-testid="nv-list">
          <li className="text-sm text-muted-foreground" data-testid="nv-count">{countsText(counts)}</li>
          {rows.map((r) => {
            const scheduled = !r.archived_at && Date.parse(r.published_at) > Date.now();
            return (
              <li key={r.id}>
                <Card data-testid="nv-item" data-archived={r.archived_at ? "true" : "false"} data-pinned={r.pinned ? "true" : "false"} className={r.archived_at ? "opacity-70" : undefined}>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      {r.pinned && !r.archived_at ? <Badge tone="info">Fixado</Badge> : null}
                      {r.archived_at ? <Badge tone="muted">Arquivado</Badge> : scheduled ? <Badge tone="warning">Agendado</Badge> : <Badge tone="success">Publicado</Badge>}
                      <span className="text-xs text-muted-foreground">{fmt(r.published_at)}</span>
                    </div>
                    <h3 className="break-words text-base font-semibold text-foreground" data-testid="nv-item-title">{r.title}</h3>
                    <p className="whitespace-pre-wrap break-words text-sm text-foreground">{r.body}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => { setFormError(null); setDialog({ editing: r }); }}><Pencil className="h-4 w-4" aria-hidden /> Editar</Button>
                      {!r.archived_at ? (
                        <Button size="sm" variant="outline" disabled={update.isPending} onClick={() => quick(r, { pinned: !r.pinned }, r.pinned ? "Aviso desafixado." : "Aviso fixado no topo.")}>
                          {r.pinned ? <><PinOff className="h-4 w-4" aria-hidden /> Desafixar</> : <><Pin className="h-4 w-4" aria-hidden /> Fixar</>}
                        </Button>
                      ) : null}
                      <Button size="sm" variant="outline" disabled={update.isPending} onClick={() => quick(r, { archived: !r.archived_at }, r.archived_at ? "Aviso voltou para as novidades." : "Aviso arquivado: some do app.")}>
                        {r.archived_at ? <><ArchiveRestore className="h-4 w-4" aria-hidden /> Desarquivar</> : <><Archive className="h-4 w-4" aria-hidden /> Arquivar</>}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <AnnouncementDialog open={dialog !== null} editing={dialog?.editing ?? null} busy={create.isPending || update.isPending} error={formError} onClose={() => setDialog(null)} onSave={save} />
    </div>
  );
}
