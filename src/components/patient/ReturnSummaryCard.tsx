// Resumo para o retorno (#2576): síntese dos últimos atendimentos finalizados, na ficha (Resumo) e no início de um atendimento de retorno.
// Abrir a tela só LÊ o resumo guardado; gerar é sob clique.
import { useState } from "react";
import { History, Sparkles } from "lucide-react";

import { AiSummaryView } from "@/components/patient/AiSummaryView";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAiSummaries, useGenerateAiSummary, useLastFinalizedConsult } from "@/hooks/useAiSummary";
import { aiSummaryErrorMessage, pickSummary } from "@/lib/domain/aiSummary";

const TITLE = "Resumo para o retorno";

export function ReturnSummaryCard({ patientId, compact = false }: { patientId: string; compact?: boolean }) {
  const list = useAiSummaries(patientId);
  const last = useLastFinalizedConsult(patientId);
  const gen = useGenerateAiSummary(patientId);
  const [error, setError] = useState<string | null>(null);

  // Sem acesso clínico a RPC recusa: o bloco nem aparece (Recepção, Financeiro e Estoque não veem).
  if (list.isError) return null;
  const summary = pickSummary(list.data ?? [], "retorno");
  const run = () => {
    setError(null);
    gen.mutateAsync({ kind: "retorno" }).catch((e: unknown) => setError(aiSummaryErrorMessage(e instanceof Error ? e.message : "", "retorno")));
  };

  return (
    <Card>
      <CardHeader className="space-y-0 pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="h-4 w-4 text-muted-foreground" aria-hidden />
          {TITLE}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {list.isLoading || last.isLoading ? (
          <Skeleton className="h-12 w-full" />
        ) : summary ? (
          <AiSummaryView title="Consultas e anotações anteriores" summary={summary} generating={gen.isPending} onRefresh={run} withDates />
        ) : last.data ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              {compact
                ? "A IA organiza as consultas e anotações anteriores deste paciente para você."
                : "A IA organiza as últimas consultas e anotações deste paciente: queixa, achados, hipóteses, condutas, medicações, exames pedidos e evolução do peso."}
            </p>
            <Button size="sm" onClick={run} disabled={gen.isPending}>
              <Sparkles className="h-4 w-4" aria-hidden />
              {gen.isPending ? "Gerando…" : "Gerar resumo"}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Este paciente ainda não tem atendimento finalizado. Quando houver, o resumo do retorno aparece aqui.</p>
        )}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </CardContent>
    </Card>
  );
}
