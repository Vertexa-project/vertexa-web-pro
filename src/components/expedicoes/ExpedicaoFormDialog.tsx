import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useSaveExpedition } from "@/hooks/useExpedicoesPainel";
import { COVER_TYPES, uploadExpeditionCover, type ExpeditionInput, type ExpeditionMode, type ExpeditionsOverview } from "@/lib/api/expedicoesPainel";
import {
  COVER_ARTS, DAY_RULE_TEXT, DESCRIPTION_MAX, MODE_LABEL, TITLE_MAX, coverSrc, daysText, durationDays, metersText, panelError, validateExpeditionForm,
} from "@/lib/domain/expedicoes";

export interface FormSeed { id: string | null; values: ExpeditionInput; locked: boolean }
type Limits = Pick<ExpeditionsOverview, "min_days" | "max_days" | "day_meters">;

const NATIVE_SELECT = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";
const todayIso = (): string => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);   // dia de hoje em Brasília (UTC−3)

/** Nova expedição ou editar. O servidor recalcula duração e meta (dias × 100 m) e revalida tudo; aqui a pessoa já vê o que vai acontecer. */
export function ExpedicaoFormDialog({ clinicId, seed, limits, onClose, onSaved }: { clinicId: string; seed: FormSeed | null; limits: Limits; onClose: () => void; onSaved: (msg: string) => void }) {
  const [v, setV] = useState<ExpeditionInput>(seed?.values ?? { title: "", description: "", coverUrl: "", start: "", end: "", mode: "ambos" });
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const save = useSaveExpedition(clinicId);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (seed) { setV(seed.values); setError(null); setShowErrors(false); } }, [seed]);
  if (!seed) return null;

  const locked = seed.locked;
  const startChanged = seed.id === null || v.start !== seed.values.start;
  const errors = validateExpeditionForm(v, { minDays: limits.min_days, maxDays: limits.max_days, dayMeters: limits.day_meters }, todayIso(), startChanged);
  const days = durationDays(v.start, v.end);
  const set = <K extends keyof ExpeditionInput>(k: K, val: ExpeditionInput[K]) => setV((o) => ({ ...o, [k]: val }));
  const preview = coverSrc(v.coverUrl.trim());

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setError(null); setUploading(true);
    try { set("coverUrl", await uploadExpeditionCover(clinicId, f)); } catch (e) { setError(panelError(e)); } finally { setUploading(false); if (file.current) file.current.value = ""; }
  };
  const submit = () => {
    setShowErrors(true);
    if (Object.keys(errors).length > 0) return;
    setError(null);
    save.mutate({ id: seed.id, input: v }, {
      onSuccess: () => onSaved(seed.id ? "Expedição atualizada. Quem já sobe vê o texto e a capa novos." : "Expedição criada. Ela já aparece para os pacientes da clínica."),
      onError: (e) => setError(panelError(e)),
    });
  };
  const err = (k: keyof ExpeditionInput) => (showErrors ? errors[k] : undefined);

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{seed.id ? "Editar expedição" : "Nova expedição"}</DialogTitle>
          <DialogDescription>Os pacientes da sua clínica veem esta expedição no Explorar do app, com a capa, as datas e o modo.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {locked && <p role="note" className="rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground" data-testid="locked-note">Já tem gente subindo: datas e modo não mudam mais. Nome, texto e capa podem mudar.</p>}

          <div className="space-y-1.5">
            <Label htmlFor="exp-title">Nome</Label>
            <Input id="exp-title" value={v.title} maxLength={TITLE_MAX} onChange={(e) => set("title", e.target.value)} aria-invalid={Boolean(err("title"))} placeholder="Ex.: Expedição Verão da clínica" />
            {err("title") && <p role="alert" className="text-xs text-destructive">{err("title")}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="exp-desc">Texto para o paciente <span className="font-normal text-muted-foreground">(opcional)</span></Label>
            <Textarea id="exp-desc" rows={3} value={v.description} maxLength={DESCRIPTION_MAX} onChange={(e) => set("description", e.target.value)} aria-invalid={Boolean(err("description"))} />
            {err("description") && <p role="alert" className="text-xs text-destructive">{err("description")}</p>}
          </div>

          <fieldset className="space-y-2 rounded-md border border-border p-3">
            <legend className="px-1 text-sm font-medium">Capa</legend>
            {preview && <img src={preview} alt="Prévia da capa" className="h-28 w-full max-w-full rounded-md object-cover" data-testid="cover-preview" />}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="exp-art">Arte do Vertexa</Label>
                <select id="exp-art" className={NATIVE_SELECT} value={COVER_ARTS.some((a) => a.path === v.coverUrl) ? v.coverUrl : ""} onChange={(e) => { if (e.target.value) set("coverUrl", e.target.value); }}>
                  <option value="">Escolher uma arte…</option>
                  {COVER_ARTS.map((a) => <option key={a.path} value={a.path}>{a.label}</option>)}
                </select>
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="exp-file">Enviar imagem</Label>
                <input id="exp-file" ref={file} type="file" accept={Object.keys(COVER_TYPES).join(",")} disabled={uploading} onChange={(e) => void onFile(e.target.files?.[0])}
                  className="block w-full max-w-full text-sm file:mr-2 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:py-2 file:text-sm" data-testid="cover-file" />
                <p className="text-xs text-muted-foreground">JPG, PNG ou WebP, até 2 MB.</p>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="exp-cover">Ou o link da imagem</Label>
              <Input id="exp-cover" inputMode="url" value={v.coverUrl} onChange={(e) => set("coverUrl", e.target.value)} placeholder="https://…" aria-invalid={Boolean(err("coverUrl"))} />
              {err("coverUrl") && <p role="alert" className="text-xs text-destructive">{err("coverUrl")}</p>}
            </div>
            {uploading && <p role="status" className="text-xs text-muted-foreground">Enviando a imagem…</p>}
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="exp-start">Início</Label>
              <Input id="exp-start" type="date" value={v.start} disabled={locked} onChange={(e) => set("start", e.target.value)} aria-invalid={Boolean(err("start"))} />
              {err("start") && <p role="alert" className="text-xs text-destructive">{err("start")}</p>}
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="exp-end">Fim</Label>
              <Input id="exp-end" type="date" value={v.end} disabled={locked} onChange={(e) => set("end", e.target.value)} aria-invalid={Boolean(err("end"))} />
              {err("end") && <p role="alert" className="text-xs text-destructive">{err("end")}</p>}
            </div>
          </div>
          <p className="text-sm text-muted-foreground" data-testid="goal-line">
            {days !== null && days >= limits.min_days && days <= limits.max_days
              ? `${daysText(days)} · meta de ${metersText(days * limits.day_meters)} (${limits.day_meters} m por dia cumprido)`
              : `A expedição da clínica dura de ${limits.min_days} a ${limits.max_days} dias; a meta é de ${limits.day_meters} m por dia.`}
          </p>

          <div className="space-y-1.5">
            <Label htmlFor="exp-mode">Como se sobe</Label>
            <select id="exp-mode" className={NATIVE_SELECT} value={v.mode} disabled={locked} onChange={(e) => set("mode", e.target.value as ExpeditionMode)}>
              {(Object.keys(MODE_LABEL) as ExpeditionMode[]).map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
            </select>
          </div>

          <p className="rounded-md bg-muted/40 p-3 text-sm text-muted-foreground" data-testid="day-rule">{DAY_RULE_TEXT}</p>
          {error && <p role="alert" className="text-sm text-destructive" data-testid="form-error">{error}</p>}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
          <Button onClick={submit} disabled={save.isPending || uploading} data-testid="form-save">{save.isPending ? "Salvando…" : seed.id ? "Salvar" : "Criar expedição"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
