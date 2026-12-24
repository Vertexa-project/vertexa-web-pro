// Plano de consulta e retorno na ficha e no atendimento (#2660 E5, #3428 C15): leva à tela de revisão. Só aparece para
// quem tem acesso clínico ao paciente (a leitura do rascunho recusa Recepção/Financeiro: o bloco some).
import { Link } from "react-router-dom";
import { FileText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useReturnReportState } from "@/hooks/useReturnReport";
import { isoDateBRText } from "@/lib/domain/patientReminders";

export function ReturnReportCard({ patientId, encounterId = null, compact = false }: { patientId: string; encounterId?: string | null; compact?: boolean }) {
  const q = useReturnReportState(patientId);
  if (q.isError) return null;
  const draft = q.data?.draft ?? null;
  const last = q.data?.lastIssuedOn ?? null;

  return (
    <Card>
      <CardHeader className="space-y-0 pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <FileText className="h-4 w-4 text-muted-foreground" aria-hidden />
          Plano de consulta e retorno
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {q.isLoading ? (
          <Skeleton className="h-12 w-full" />
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {compact
                ? "Revise o plano do paciente e aprove para enviar, com as datas dos próximos retornos."
                : "O plano é montado com o que está na ficha: prioridades, exames, alimentação, treino, prescrições e cronograma. Você revisa, aprova e o paciente recebe no app."}
            </p>
            {draft ? <p className="text-xs text-muted-foreground">Há um rascunho salvo. Continue de onde parou.</p> : null}
            {last ? <p className="text-xs text-muted-foreground">Último plano aprovado em {isoDateBRText(last)}.</p> : null}
            <Button size="sm" asChild>
              <Link to={`/pacientes/${patientId}/plano${encounterId ? `?atendimento=${encounterId}` : ""}`}>
                <FileText className="h-4 w-4" aria-hidden />
                {draft ? "Continuar o plano" : "Revisar o plano"}
              </Link>
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
