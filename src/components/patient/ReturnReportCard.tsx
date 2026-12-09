// Relatório de retorno na ficha e no atendimento (Quadro #2660 · E5). Só aparece para quem tem acesso clínico ao paciente
// (a leitura do rascunho recusa Recepção/Financeiro: o bloco some, como o resumo para o retorno).
import { useState } from "react";
import { FileText } from "lucide-react";

import { ReturnReportDialog } from "./ReturnReportDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useReturnReportState } from "@/hooks/useReturnReport";
import { isoDateBRText } from "@/lib/domain/patientReminders";

export function ReturnReportCard({ patientId, patientName, encounterId = null, compact = false }: { patientId: string; patientName: string; encounterId?: string | null; compact?: boolean }) {
  const q = useReturnReportState(patientId);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  if (q.isError) return null;
  const draft = q.data?.draft ?? null;
  const last = q.data?.lastIssuedOn ?? null;

  return (
    <Card>
      <CardHeader className="space-y-0 pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <FileText className="h-4 w-4 text-muted-foreground" aria-hidden />
          Relatório de retorno
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {q.isLoading ? (
          <Skeleton className="h-12 w-full" />
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {compact
                ? "Monte o relatório com exames, condutas, treino, alimentação e suplementação, marque os próximos retornos e envie ao paciente."
                : "Monta o PDF para o paciente com os exames do período, o que foi decidido, o treino, a alimentação e a suplementação atuais, e o cronograma dos próximos retornos. Cada marco vira lembrete para a equipe e para o paciente."}
            </p>
            {draft ? <p className="text-xs text-muted-foreground">Há um rascunho salvo. Continue de onde parou.</p> : null}
            {last ? <p className="text-xs text-muted-foreground">Último relatório emitido em {isoDateBRText(last)}.</p> : null}
            <Button size="sm" onClick={() => { setNotice(null); setOpen(true); }}>
              <FileText className="h-4 w-4" aria-hidden />
              {draft ? "Continuar o relatório" : "Gerar relatório de retorno"}
            </Button>
          </>
        )}
        {notice ? <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{notice}</p> : null}
      </CardContent>
      <ReturnReportDialog open={open} onOpenChange={setOpen} patientId={patientId} patientName={patientName} encounterId={encounterId} onIssued={setNotice} />
    </Card>
  );
}
