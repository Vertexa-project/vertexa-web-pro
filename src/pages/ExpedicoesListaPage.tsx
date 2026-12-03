import { useState } from "react";
import { Mountain, Plus } from "lucide-react";

import { ExpedicaoFormDialog, type FormSeed } from "@/components/expedicoes/ExpedicaoFormDialog";
import { ErrorState } from "@/components/feedback/ErrorState";
import { PageHeader } from "@/components/PageHeader";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useExpedicoesAccess } from "@/hooks/useExpedicoesAccess";
import { useArchiveExpedition, useExpeditionsOverview, useSetClinicExpeditions } from "@/hooks/useExpedicoesPainel";
import type { ExpeditionInput, PanelExpedition } from "@/lib/api/expedicoesPainel";
import { coverSrc, daysText, fmtDay, metersText, MODE_LABEL, panelError, STATUS_LABEL, STATUS_TONE } from "@/lib/domain/expedicoes";

const todayIso = (): string => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
const addDays = (iso: string, n: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const seedOf = (e: PanelExpedition): FormSeed => ({
  id: e.id, locked: e.locked,
  values: { title: e.title, description: e.description ?? "", coverUrl: e.cover_url ?? "", start: e.window_start ?? "", end: e.window_end ?? "", mode: e.mode },
});
/** «Usar como base»: a temporada do catálogo vira uma expedição da clínica, com datas novas (o catálogo é global e não muda por clínica). */
const baseSeed = (e: PanelExpedition, minDays: number, maxDays: number): FormSeed => {
  const start = todayIso();
  const values: ExpeditionInput = {
    title: `${e.title} da clínica`.slice(0, 60), description: e.description ?? "", coverUrl: e.cover_url ?? "", start,
    end: addDays(start, Math.min(maxDays, Math.max(minDays, e.duration_days)) - 1), mode: e.mode,
  };
  return { id: null, locked: false, values };
};

function Dates({ e }: { e: PanelExpedition }) {
  if (!e.window_start || !e.window_end) return <>sem data fixa</>;
  return <>{fmtDay(e.window_start)} a {fmtDay(e.window_end)}</>;
}

/** Expedições › Expedições: liga Expedições na clínica (só admin), lista as da clínica (criar, editar, arquivar) e as temporadas do catálogo. */
export function ExpedicoesListaPage() {
  const { clinicId, isAdmin, loading: loadingAccess, allowed } = useExpedicoesAccess();
  const overview = useExpeditionsOverview(clinicId, allowed && !loadingAccess);
  const toggle = useSetClinicExpeditions(clinicId);
  const archive = useArchiveExpedition(clinicId);
  const [seed, setSeed] = useState<FormSeed | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState<PanelExpedition | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!loadingAccess && !allowed) {
    return (
      <div className="space-y-6">
        <PageHeader title="Expedições" description="Expedições da clínica." />
        <p className="text-sm text-muted-foreground" role="note">Esta área é só para a equipe clínica e a gestão da clínica.</p>
      </div>
    );
  }

  const data = overview.data;
  const setEnabled = (enabled: boolean) => {
    setNote(null); setError(null);
    toggle.mutate(enabled, {
      onSuccess: () => setNote(enabled ? "Expedições ligadas: os pacientes já veem a aba Expedições no app." : "Expedições desligadas. O histórico dos pacientes fica guardado."),
      onError: (e) => setError(panelError(e)),
    });
  };
  const doArchive = (e: PanelExpedition, archived: boolean) => {
    setNote(null); setError(null);
    archive.mutate({ id: e.id, archived }, {
      onSuccess: () => setNote(archived ? "Expedição arquivada: sai do Explorar, e quem já sobe continua subindo." : "Expedição restaurada: volta ao Explorar."),
      onError: (er) => setError(panelError(er)),
    });
  };

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        title="Expedições"
        description="Ligue as Expedições na clínica, crie as expedições dos seus pacientes e veja o que está no ar."
        actions={data ? <Button onClick={() => setSeed({ id: null, locked: false, values: { title: "", description: "", coverUrl: "", start: todayIso(), end: addDays(todayIso(), data.min_days - 1), mode: "ambos" } })} data-testid="new-expedition"><Plus className="mr-1 h-4 w-4" aria-hidden />Nova expedição</Button> : undefined}
      />

      {note && <p role="status" className="text-sm text-success" data-testid="exp-note">{note}</p>}
      {error && <p role="alert" className="text-sm text-destructive" data-testid="exp-error">{error}</p>}

      {loadingAccess || overview.isLoading ? (
        <div className="space-y-3" data-testid="exp-loading">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}</div>
      ) : overview.isError || !data ? (
        <ErrorState onRetry={() => overview.refetch()} />
      ) : (
        <>
          <Card>
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">Expedições na clínica</p>
                <p className="text-sm text-muted-foreground" data-testid="switch-state">
                  {data.enabled ? "Ligadas: os pacientes veem a aba Expedições no app." : "Desligadas: os pacientes ainda não veem a aba Expedições."}
                </p>
                {!isAdmin && <p className="text-xs text-muted-foreground" data-testid="switch-note">Só o administrador da clínica liga ou desliga.</p>}
              </div>
              <button
                type="button" role="switch" aria-checked={data.enabled} aria-label="Expedições na clínica" data-testid="switch"
                disabled={!isAdmin || toggle.isPending}
                onClick={() => (data.enabled ? setConfirmOff(true) : setEnabled(true))}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${data.enabled ? "bg-primary" : "bg-muted-foreground/40"}`}
              >
                <span className={`inline-block h-5 w-5 rounded-full bg-background shadow transition-transform ${data.enabled ? "translate-x-6" : "translate-x-1"}`} />
              </button>
            </CardContent>
          </Card>

          <section aria-labelledby="exp-mine" className="space-y-3">
            <h2 id="exp-mine" className="text-base font-medium text-foreground">Expedições da sua clínica</h2>
            {data.clinic.length === 0 ? (
              <Card><CardContent className="flex flex-col items-center gap-2 py-10 text-center" data-testid="exp-empty">
                <Mountain className="h-8 w-8 text-muted-foreground" aria-hidden />
                <p className="text-sm font-medium text-foreground">Sua clínica ainda não criou nenhuma expedição.</p>
                <p className="max-w-md text-sm text-muted-foreground">Crie uma com nome, capa, datas e modo. Ela aparece no Explorar do app dos pacientes da clínica assim que for criada.</p>
              </CardContent></Card>
            ) : (
              <ul className="space-y-3" aria-label="Expedições da clínica" data-testid="clinic-list">
                {data.clinic.map((e) => (
                  <li key={e.id}>
                    <Card data-testid="clinic-expedition" data-status={e.status}>
                      <CardContent className="flex min-w-0 flex-col gap-3 p-4 sm:flex-row">
                        {coverSrc(e.cover_url) ? <img src={coverSrc(e.cover_url) ?? ""} alt="" className="h-24 w-full shrink-0 rounded-md object-cover sm:w-40" /> : null}
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="min-w-0 break-words text-sm font-semibold text-foreground" data-testid="exp-title">{e.title}</h3>
                            <Badge tone={STATUS_TONE[e.status]} data-testid="exp-status">{STATUS_LABEL[e.status]}</Badge>
                            <Badge tone="outline">{MODE_LABEL[e.mode]}</Badge>
                          </div>
                          <p className="text-sm text-muted-foreground"><Dates e={e} /> · {daysText(e.duration_days)} · meta de {metersText(e.goal_meters)}</p>
                          <p className="text-sm text-muted-foreground" data-testid="exp-people">{e.enrolled === 1 ? "1 inscrito" : `${e.enrolled} inscritos`} · {e.active === 1 ? "1 subindo agora" : `${e.active} subindo agora`}</p>
                          <div className="flex flex-wrap gap-2">
                            <Button size="sm" variant="outline" onClick={() => setSeed(seedOf(e))} data-testid="edit">Editar</Button>
                            {e.is_active
                              ? <Button size="sm" variant="outline" disabled={archive.isPending} onClick={() => setConfirmArchive(e)} data-testid="archive">Arquivar</Button>
                              : <Button size="sm" variant="outline" disabled={archive.isPending} onClick={() => doArchive(e, false)} data-testid="restore">Restaurar</Button>}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="exp-cat" className="space-y-3">
            <h2 id="exp-cat" className="text-base font-medium text-foreground">Temporadas e trilhas do Vertexa</h2>
            <p className="text-sm text-muted-foreground">Já aparecem para os pacientes quando as Expedições estão ligadas. As datas das temporadas são do Vertexa; para uma temporada com as datas da sua clínica, use como base.</p>
            <ul className="grid gap-2 sm:grid-cols-2" aria-label="Catálogo do Vertexa" data-testid="catalog-list">
              {data.catalog.map((e) => (
                <li key={e.id}>
                  <Card data-testid="catalog-expedition"><CardContent className="space-y-1 p-3">
                    <div className="flex flex-wrap items-center gap-2"><span className="min-w-0 break-words text-sm font-medium text-foreground">{e.title}</span><Badge tone="outline">{MODE_LABEL[e.mode]}</Badge></div>
                    <p className="text-xs text-muted-foreground"><Dates e={e} /> · {daysText(e.duration_days)} · {metersText(e.goal_meters)}</p>
                    {e.slug !== "cume-coletivo" && <Button size="sm" variant="ghost" className="px-0 text-primary-ink" onClick={() => setSeed(baseSeed(e, data.min_days, data.max_days))} data-testid="use-base">Usar como base</Button>}
                  </CardContent></Card>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      {data && clinicId && (
        <ExpedicaoFormDialog clinicId={clinicId} seed={seed} limits={data} onClose={() => setSeed(null)} onSaved={(msg) => { setSeed(null); setError(null); setNote(msg); }} />
      )}

      <AlertDialog open={confirmOff} onOpenChange={setConfirmOff}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desligar as Expedições?</AlertDialogTitle>
            <AlertDialogDescription>Os pacientes deixam de ver a aba Expedições no app. As subidas e o histórico ficam guardados e voltam quando você religar.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setConfirmOff(false); setEnabled(false); }} data-testid="switch-off-confirm">Desligar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmArchive !== null} onOpenChange={(o) => { if (!o) setConfirmArchive(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Arquivar esta expedição?</AlertDialogTitle>
            <AlertDialogDescription>Ela sai do Explorar e ninguém novo entra. Quem já sobe continua subindo, e nada é apagado. Dá para restaurar depois.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirmArchive) doArchive(confirmArchive, true); setConfirmArchive(null); }} data-testid="archive-confirm">Arquivar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
