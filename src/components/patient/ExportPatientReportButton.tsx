import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { FileText, Loader2 } from "lucide-react";

import { AnalysisReportDialog } from "@/components/patient/AnalysisReportDialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DEFAULT_REPORT_SECTIONS, isReportAuthzError } from "@/lib/api/report";
import { getLastFinalizedConsultAt } from "@/lib/api/lastConsultation";
import {
  CUSTOM_PERIOD as CUSTOM,
  PERIOD_PRESETS as PERIODS,
  SINCE_LAST_CONSULT,
  SINCE_LAST_LABEL,
  resolveReportPeriod,
  sinceLastState,
  ymd,
} from "@/lib/domain/reportPeriod";
import { captureException } from "@/lib/observability/sentry";
import { usePdfWarmup } from "@/hooks/usePdfWarmup";

/**
 * Botão "Relatório completo (PDF)". O ÚNICO caminho para o pacote é a RPC export_patient_report
 * (autoriza + audita + retorna); a partir do JSON monta o PDF no client. Autorização negada (42501)
 * → mensagem clara + Sentry source:"authz" (SEM PII). Período default: 90 dias.
 */
export function ExportPatientReportButton({ patientId }: { patientId: string }) {
  usePdfWarmup();
  // Fotos do período padrão (90 dias) já reduzidas antes do clique (D236).
  useEffect(() => {
    if (!patientId || import.meta.env.MODE === "test") return;
    const t = window.setTimeout(() => {
      void import("@/lib/pdf/generatePatientReport").then((m) => m.prefetchReportPhotos(patientId)).catch(() => undefined);
    }, 2500); // depois de a ficha terminar de abrir (D285)
    return () => window.clearTimeout(t);
  }, [patientId]);
  const [periodValue, setPeriodValue] = useState<string>("90");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Data da última consulta concluída (habilita "Desde a última consulta"); erro/sem consulta = desabilitado.
  const lastConsult = useQuery({
    queryKey: ["patient", patientId, "last-finalized-consult"],
    queryFn: () => getLastFinalizedConsultAt(patientId),
    enabled: Boolean(patientId),
    staleTime: 60_000,
  });
  const lastConsultYmd = lastConsult.data ? ymd(new Date(lastConsult.data)) : null;
  const sinceLast = sinceLastState(lastConsultYmd);

  async function handleExport() {
    setError(null);
    setGenerating(true);
    try {
      const now = new Date();
      const resolved = resolveReportPeriod(periodValue, now, { customFrom, customTo, lastConsultYmd });
      if (!resolved.ok) {
        setError(resolved.error);
        setGenerating(false);
        return;
      }
      const fromYmd = resolved.from;
      const toYmd = resolved.to;
      // Lazy: @react-pdf só entra no bundle ao exportar de fato.
      const { downloadPatientReport } = await import("@/lib/pdf/generatePatientReport");
      await downloadPatientReport(
        { patientId, from: fromYmd, to: toYmd, sections: DEFAULT_REPORT_SECTIONS, surface: "web" },
        now,
      );
    } catch (err) {
      if (isReportAuthzError(err)) {
        // A1: negação reportada como authz, SEM PII (sem nome/id de paciente em texto livre).
        captureException(new Error("patient report export denied"), { source: "authz", scope: "report-export" });
        setError("Você não tem permissão para exportar este paciente.");
      } else {
        captureException(new Error("patient report export failed"), { source: "report-export" });
        setError("Não foi possível gerar o relatório. Tente novamente.");
      }
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="flex min-w-0 max-w-full flex-col items-end gap-1">
      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
        <Select value={periodValue} onValueChange={setPeriodValue} disabled={generating}>
          <SelectTrigger className="h-9 w-52 max-w-full" aria-label="Período do relatório">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PERIODS.map((p) => (
              <SelectItem key={p.value} value={p.value}>
                {p.label}
              </SelectItem>
            ))}
            <SelectItem value={SINCE_LAST_CONSULT} disabled={!sinceLast.enabled}>
              {SINCE_LAST_LABEL}
            </SelectItem>
            <SelectItem value={CUSTOM}>Personalizado…</SelectItem>
          </SelectContent>
        </Select>
        {periodValue === CUSTOM ? (
          <>
            <input
              type="date"
              aria-label="Data inicial do relatório"
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              value={customFrom}
              max={customTo || undefined}
              disabled={generating}
              onChange={(e) => setCustomFrom(e.target.value)}
            />
            <span className="text-xs text-muted-foreground">até</span>
            <input
              type="date"
              aria-label="Data final do relatório"
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              value={customTo}
              min={customFrom || undefined}
              disabled={generating}
              onChange={(e) => setCustomTo(e.target.value)}
            />
          </>
        ) : null}
        <Button variant="outline" size="sm" onClick={handleExport} disabled={generating}>
          {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
          {generating ? "Gerando…" : "Relatório completo (PDF)"}
        </Button>
        <AnalysisReportDialog patientId={patientId} />
      </div>
      {!sinceLast.enabled && !lastConsult.isLoading ? (
        <p className="max-w-full text-xs text-muted-foreground">“{SINCE_LAST_LABEL}” indisponível: {sinceLast.hint}</p>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
