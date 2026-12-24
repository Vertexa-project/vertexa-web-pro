import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Award, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { weekPointsQuery } from "@/hooks/weekPointsQuery";
import { useClinic } from "@/hooks/useClinic";
import { usePdfWarmup } from "@/hooks/usePdfWarmup";
import { goalText, goalsText, noteSignature, periodText, streakText, vriText } from "@/lib/domain/weekPoints";
import type { PatientDetail } from "@/types/db";

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-md border p-3">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 break-words text-base font-semibold text-foreground">{value}</p>
    </div>
  );
}

/** Card de pontos da semana: o mesmo que o paciente vê no app, com o PDF de uma página para quem pedir. */
export function PointsCard({ patient }: { patient: PatientDetail }) {
  usePdfWarmup();
  const q = useQuery(weekPointsQuery(patient.id));
  const clinic = useClinic(patient.clinic_id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sem acesso clínico o banco recusa: o bloco nem aparece (Recepção e Financeiro não veem).
  if ((q.error as { code?: string } | null)?.code === "42501") return null;
  const p = q.data;

  async function download() {
    if (!p) return;
    setError(null);
    setBusy(true);
    try {
      const { downloadPointsReport } = await import("@/lib/pdf/generatePointsReport");
      await downloadPointsReport({ patientName: patient.profile?.full_name ?? "Paciente", goal: patient.goal, clinicName: clinic.data?.name ?? null, points: p });
    } catch (e) {
      console.error("[VERTEXA] Falha ao gerar PDF de pontos:", e);
      setError("Não foi possível gerar o PDF. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-testid="points-card">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <Award className="h-4 w-4 text-primary" aria-hidden /> Card de pontos
          </CardTitle>
          <p className="text-xs text-muted-foreground">{p ? `Últimos 7 dias: ${periodText(p)}. É o que o paciente vê no app.` : "Últimos 7 dias. É o que o paciente vê no app."}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void download()} disabled={!p || busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          {busy ? "Gerando…" : "PDF de uma página"}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {q.isError ? (
          <p role="alert" className="text-sm text-destructive">
            Não foi possível carregar o card de pontos.{" "}
            <button type="button" className="underline" onClick={() => void q.refetch()}>Tentar de novo</button>
          </p>
        ) : !p ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Metric label="VRI" value={vriText(p)} />
              <Metric label="Sequência" value={streakText(p)} />
              <Metric label="Metas cumpridas" value={goalsText(p)} />
            </div>
            {p.goals.length ? (
              <ul className="space-y-1 text-sm">
                {p.goals.map((g) => (
                  <li key={g.area} className="flex flex-wrap justify-between gap-x-3">
                    <span className="text-foreground">{g.label}</span>
                    <span className="text-muted-foreground">{goalText(g)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="text-xs text-muted-foreground">Meta cumprida = 80% do previsto. Ponto forte só com 80% em 4 semanas.</p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-md bg-muted/40 p-3" data-testid="points-strong">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ponto forte</p>
                <p className="mt-1 text-sm text-foreground">{p.strong?.text ?? p.strong_empty}</p>
              </div>
              <div className="rounded-md bg-muted/40 p-3" data-testid="points-improve">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Para melhorar</p>
                <p className="mt-1 text-sm text-foreground">{p.improve?.text ?? p.improve_empty}</p>
              </div>
            </div>
            <p className="text-sm text-muted-foreground" data-testid="points-note">
              {p.note ? `Recado publicado: “${p.note.body}” (${noteSignature(p.note)})` : "Nenhum recado publicado nesta semana."}
            </p>
          </>
        )}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </CardContent>
    </Card>
  );
}
