import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText, Loader2 } from "lucide-react";

import { PhotoHeightMarker } from "@/components/patient/PhotoHeightMarker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listAnalysisPhotos } from "@/lib/api/analysisReport";
import { isReportAuthzError } from "@/lib/api/report";
import { DEFAULT_MARKS, type BodyMarks } from "@/lib/domain/analysis/align";
import { brDate } from "@/lib/domain/analysis/next";
import { clinicDay, PERIOD_CHOICES, recentMonths, resolveAnalysisPeriod, type PeriodChoice } from "@/lib/domain/analysis/period";
import { choosePairs, PAIR_LABEL, unposedCount, type PairMode } from "@/lib/domain/analysis/photos";
import { cropOf } from "@/lib/domain/photoFrame";
import { PHOTO_POSES, POSE_LABEL, type PhotoPose } from "@/lib/domain/photoPose";
import { captureException } from "@/lib/observability/sentry";
import { resolvePhotoUri } from "@/lib/pdf/photoUri";

const VERSIONS = [
  { value: "visual", label: "Visual", hint: "Até 4 páginas, para o paciente" },
  { value: "tecnica", label: "Técnica", hint: "Até 5 páginas, para a consulta" },
] as const;

const field = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm";

export function AnalysisReportDialog({ patientId }: { patientId: string }) {
  const [open, setOpen] = useState(false);
  const today = clinicDay(new Date());
  const [version, setVersion] = useState<(typeof VERSIONS)[number]["value"]>("visual");
  const [choice, setChoice] = useState<PeriodChoice>("90");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [pairMode, setPairMode] = useState<PairMode>("first");
  const [views, setViews] = useState<PhotoPose[]>([...PHOTO_POSES]);
  const [marks, setMarks] = useState<Record<string, BodyMarks>>({});
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resolved = resolveAnalysisPeriod(choice, today, { month, from, to });
  const range = resolved.ok ? resolved.period : null;

  // As fotos do período, já reduzidas e enquadradas: a marcação vale sobre a mesma imagem que vai ao PDF.
  const photos = useQuery({
    queryKey: ["analysis-photos", patientId, range?.from, range?.to],
    queryFn: () => listAnalysisPhotos(patientId, range!.from, range!.to),
    enabled: open && range != null,
  });
  const pairs = choosePairs(photos.data ?? [], pairMode, views);
  const chosen = pairs.flatMap((p) => [p.before && { p: p.before, label: `${p.label}, antes` }, p.after && { p: p.after, label: `${p.label}, agora` }].filter((x) => !!x));
  const images = useQuery({
    queryKey: ["analysis-photo-images", patientId, chosen.map((c) => c.p.id)],
    queryFn: async () => Object.fromEntries(await Promise.all(chosen.map(async (c) => [c.p.id, await resolvePhotoUri(c.p.storage_path, c.p.photo_url, cropOf(c.p))] as const))),
    enabled: open && chosen.length > 0,
  });
  const unposed = unposedCount(photos.data ?? []);

  async function generate() {
    if (!resolved.ok) return setError(resolved.error);
    setError(null);
    setGenerating(true);
    try {
      const { downloadAnalysisReport } = await import("@/lib/pdf/analysis/generate");
      await downloadAnalysisReport({ patientId, version, period: resolved.period, pairMode, views, marks });
    } catch (err) {
      const denied = isReportAuthzError(err);
      captureException(new Error(denied ? "analysis report denied" : "analysis report failed"), { source: denied ? "authz" : "report-export", scope: "analysis-report" });
      setError(denied ? "Você não tem permissão para exportar este paciente." : "Não foi possível gerar o relatório. Tente novamente.");
    } finally {
      setGenerating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); setError(null); }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <FileText className="h-4 w-4" />
          Relatório de análise
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Relatório de análise</DialogTitle>
          <DialogDescription>Compara o período escolhido com o anterior do mesmo tamanho.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4 overflow-x-hidden">
          <div role="radiogroup" aria-label="Versão" className="grid grid-cols-2 gap-2">
            {VERSIONS.map((v) => (
              <button key={v.value} type="button" role="radio" aria-checked={version === v.value} onClick={() => setVersion(v.value)}
                className={`rounded-md border p-3 text-left ${version === v.value ? "border-primary bg-primary/5" : "border-input"}`}>
                <span className="block text-sm font-medium">{v.label}</span>
                <span className="block text-xs text-muted-foreground">{v.hint}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Select value={choice} onValueChange={(v) => setChoice(v as PeriodChoice)}>
              <SelectTrigger aria-label="Período da análise"><SelectValue /></SelectTrigger>
              <SelectContent>{PERIOD_CHOICES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={pairMode} onValueChange={(v) => setPairMode(v as PairMode)}>
              <SelectTrigger aria-label="Par de fotos"><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(PAIR_LABEL) as PairMode[]).map((m) => <SelectItem key={m} value={m}>{PAIR_LABEL[m]}</SelectItem>)}</SelectContent>
            </Select>
            {choice === "month" ? (
              <select aria-label="Mês da análise" className={field} value={month} onChange={(e) => setMonth(e.target.value)}>
                {recentMonths(today).map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            ) : null}
            {choice === "custom" ? (
              <>
                <input type="date" aria-label="Data inicial da análise" className={field} value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} />
                <input type="date" aria-label="Data final da análise" className={field} value={to} min={from || undefined} max={today} onChange={(e) => setTo(e.target.value)} />
              </>
            ) : null}
          </div>
          {resolved.ok ? (
            <p className="text-xs text-muted-foreground">De {brDate(resolved.period.from)} a {brDate(resolved.period.to)}, contra {brDate(resolved.period.prevFrom)} a {brDate(resolved.period.prevTo)}.</p>
          ) : <p className="text-xs text-destructive">{resolved.error}</p>}

          <fieldset className="flex flex-wrap gap-4">
            <legend className="mb-1 text-sm font-medium">Vistas das fotos</legend>
            {PHOTO_POSES.map((pose) => (
              <label key={pose} className="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-primary" checked={views.includes(pose)}
                  onChange={(e) => setViews(e.target.checked ? [...views, pose] : views.filter((v) => v !== pose))} />
                {POSE_LABEL[pose]}
              </label>
            ))}
          </fieldset>

          {photos.isLoading || images.isLoading ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando fotos…</p>
          ) : photos.isError || images.isError ? (
            <p role="alert" className="text-sm text-destructive">Não foi possível carregar as fotos. Feche e abra de novo.</p>
          ) : chosen.length === 0 ? (
            <p className="text-sm text-muted-foreground">{range ? "Sem fotos das vistas escolhidas neste período. O relatório sai sem elas." : ""}</p>
          ) : (
            <div>
              <p className="mb-2 text-sm">Ajuste as linhas no topo da cabeça e nos pés de cada foto para alinhar o par.</p>
              <div className="grid grid-cols-2 gap-3">
                {chosen.map((c) => {
                  const uri = images.data?.[c.p.id];
                  return uri ? (
                    <PhotoHeightMarker key={c.p.id} uri={uri} label={`${c.label} (${brDate(clinicDay(c.p.taken_at))})`}
                      marks={marks[c.p.id] ?? DEFAULT_MARKS} onChange={(m) => setMarks((all) => ({ ...all, [c.p.id]: m }))} />
                  ) : <p key={c.p.id} className="text-sm text-muted-foreground">{c.label}: imagem indisponível.</p>;
                })}
              </div>
            </div>
          )}
          {unposed > 0 ? <p className="text-xs text-muted-foreground">{unposed} {unposed === 1 ? "foto sem posição ficou de fora" : "fotos sem posição ficaram de fora"}. Marque frente, lado ou costas na aba de fotos.</p> : null}
        </DialogBody>
        <DialogFooter className="flex-col items-stretch gap-2 sm:flex-col">
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <Button onClick={generate} disabled={generating || !resolved.ok || photos.isLoading}>
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
            {generating ? "Gerando…" : "Gerar PDF"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
