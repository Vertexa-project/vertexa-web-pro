import { useEffect, useMemo, useState } from "react";
import { History, Loader2, Mic } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDisciplinesList } from "@/hooks/useDisciplines";
import { useStartOptions } from "@/hooks/useClinicalTemplates";
import { clinicalErrorMessage, linkAppointment, startEncounter } from "@/lib/api/clinical";
import type { TemplateKind } from "@/lib/api/clinicalTemplates";
import { formatDateBr } from "@/lib/clinical/display";
import { reusableSummary, templatesForKind } from "@/lib/clinical/startChoice";
import { KIND_LABEL, ORIGIN_LABEL } from "@/lib/clinical/templateDraft";

const BLANK = "__blank__";

export function StartEncounterDialog({ patientId, open, onOpenChange, appointmentId }: { patientId: string; open: boolean; onOpenChange: (o: boolean) => void; appointmentId?: string }) {
  const navigate = useNavigate();
  const opts = useStartOptions(patientId, open);
  const disciplines = useDisciplinesList();
  const [kind, setKind] = useState<TemplateKind>("inicial");
  const [choice, setChoice] = useState<string>(BLANK);
  const [reuse, setReuse] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const data = opts.data;
  useEffect(() => {
    if (data) setKind(data.suggested_kind);
  }, [data]);

  const list = useMemo(() => (data ? templatesForKind(data.templates, kind, data.defaults[kind]) : []), [data, kind]);
  useEffect(() => {
    if (!data) return;
    const preferred = data.defaults[kind];
    setChoice(list.find((t) => t.id === preferred)?.id ?? list[0]?.id ?? BLANK);
  }, [data, kind, list]);

  const selected = list.find((t) => t.id === choice) ?? null;
  const labels = selected?.reusable_labels ?? [];
  const canReuse = kind === "retorno" && data?.last != null && selected !== null && labels.length > 0;
  const discLabel = (code: string | null) => (code ? disciplines.data?.find((d) => d.code === code)?.label ?? code : "Todas as especialidades");

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const id = await startEncounter(patientId, {
        kind,
        blank: choice === BLANK,
        templateId: choice === BLANK ? null : choice,
        reuse: canReuse && reuse,
      });
      // Se a ligação falhar o atendimento já existe: abre assim mesmo (a pendência continua no Hoje).
      if (appointmentId) await linkAppointment(id, appointmentId).catch(() => undefined);
      onOpenChange(false);
      navigate(`/pacientes/${patientId}/atendimento/${id}`);
    } catch (e) {
      setError(clinicalErrorMessage(e));
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => (!busy ? onOpenChange(o) : undefined)}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Iniciar atendimento</DialogTitle>
          <DialogDescription>Escolha o tipo de consulta e como quer registrar. Você pode gravar e preencher depois.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5">
          {opts.isLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Carregando modelos…
            </p>
          ) : opts.isError || !data ? (
            <p role="alert" className="text-sm text-destructive">
              Não foi possível carregar os modelos. Você pode iniciar em branco ou tentar de novo.
            </p>
          ) : (
            <>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Tipo de consulta</legend>
                {(["inicial", "retorno"] as TemplateKind[]).map((k) => (
                  <label key={k} className="flex items-start gap-2 text-sm">
                    <input type="radio" name="enc-kind" className="mt-0.5 h-4 w-4 accent-primary" checked={kind === k} onChange={() => setKind(k)} />
                    <span>
                      {KIND_LABEL[k]}
                      {k === "retorno" && data.last ? (
                        <span className="block text-xs text-muted-foreground">Última consulta finalizada em {formatDateBr(data.last.finalized_at)}.</span>
                      ) : null}
                      {k === "retorno" && !data.last ? <span className="block text-xs text-muted-foreground">Ainda não há consulta finalizada deste paciente.</span> : null}
                    </span>
                  </label>
                ))}
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Modelo</legend>
                <div className="space-y-2">
                  {list.map((t) => (
                    <label key={t.id} className="flex items-start gap-2 rounded-md border p-3 text-sm has-[:checked]:border-primary">
                      <input type="radio" name="enc-template" className="mt-0.5 h-4 w-4 shrink-0 accent-primary" checked={choice === t.id} onChange={() => setChoice(t.id)} />
                      <span className="min-w-0 space-y-1">
                        <span className="block break-words font-medium">{t.name}</span>
                        <span className="flex flex-wrap items-center gap-1.5">
                          {t.id === data.defaults[kind] ? <Badge tone="primary">Padrão</Badge> : null}
                          <Badge tone="muted">{ORIGIN_LABEL[t.origin]}</Badge>
                          <Badge tone="outline">{discLabel(t.discipline)}</Badge>
                          {t.kind !== kind ? <Badge tone="warning">{KIND_LABEL[t.kind]}</Badge> : null}
                        </span>
                        {t.description ? <span className="block text-xs text-muted-foreground">{t.description}</span> : null}
                      </span>
                    </label>
                  ))}
                  <label className="flex items-start gap-2 rounded-md border p-3 text-sm has-[:checked]:border-primary">
                    <input type="radio" name="enc-template" className="mt-0.5 h-4 w-4 shrink-0 accent-primary" checked={choice === BLANK} onChange={() => setChoice(BLANK)} />
                    <span>
                      <span className="block font-medium">Começar vazio</span>
                      <span className="block text-xs text-muted-foreground">Só um campo de texto livre, sem seções.</span>
                    </span>
                  </label>
                </div>
              </fieldset>

              {kind === "retorno" && data.last ? (
                canReuse ? (
                  <label className="flex items-start gap-2 rounded-md bg-muted/40 p-3 text-sm" data-testid="reuse-option">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary" checked={reuse} onChange={(e) => setReuse(e.target.checked)} />
                    <span className="min-w-0 space-y-1">
                      <span className="flex items-center gap-1.5 font-medium">
                        <History className="h-4 w-4 shrink-0" aria-hidden /> Reaproveitar da última consulta
                      </span>
                      <span className="block text-muted-foreground">Traz só: {reusableSummary(labels)}.</span>
                      <span className="block text-muted-foreground">
                        Exame físico, hipóteses e conduta da consulta anterior não voltam. O que vier aparece marcado como “trazido da consulta de {formatDateBr(data.last.finalized_at)}”.
                      </span>
                    </span>
                  </label>
                ) : (
                  <p className="rounded-md bg-muted/40 p-3 text-sm text-muted-foreground">
                    {choice === BLANK ? "Começando vazio, nada é trazido da consulta anterior." : "Este modelo não tem campos marcados para reaproveitar. Cada consulta começa em branco."}
                  </p>
                )
              ) : null}
            </>
          )}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => void start()} disabled={busy || opts.isLoading}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Mic className="h-4 w-4" aria-hidden />} Iniciar atendimento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

