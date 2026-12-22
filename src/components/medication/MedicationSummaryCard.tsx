// Resumo na ficha (Resumo): medicamentos em uso e próxima aplicação, com atalho para a aba Medicamentos.
import { Pill } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useMedOverview } from "@/hooks/useMedication";
import { dateBR, lateText, versionText } from "@/lib/domain/treatment";

export function MedicationSummaryCard({ patientId, onOpen }: { patientId: string; onOpen: () => void }) {
  const q = useMedOverview(patientId);
  if (q.isError) return null;   // sem acesso clínico (ex.: Recepção) ou erro: o Resumo não mostra o cartão
  const d = q.data;
  const active = (d?.items ?? []).filter((i) => i.status === "active");
  const next = d?.next[0];
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base"><Pill className="h-4 w-4 text-muted-foreground" aria-hidden />Medicamentos</CardTitle>
        <Button size="sm" variant="outline" onClick={onOpen}>Abrir medicamentos</Button>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {q.isLoading ? <Skeleton className="h-10 w-full" /> : active.length === 0 ? <p className="text-muted-foreground">Nenhum medicamento em uso na lista.{(d?.statements.length ?? 0) > 0 ? ` ${d?.statements.length} relato(s) esperando conferência.` : ""}</p> : (
          <ul className="space-y-1">{active.slice(0, 4).map((i) => <li key={i.id} className="min-w-0 break-words"><strong>{i.name}</strong> · {versionText(i.current)}{i.missing_last_date ? <span className="text-warning"> · pendência: sem data da última aplicação</span> : null}</li>)}</ul>
        )}
        {next ? <p className="break-words text-muted-foreground">Próxima aplicação: {next.item_name}, {dateBR(next.scheduled_on)}{next.state === "late" ? ` · ${lateText(next.days_late)}` : ""}{next.report?.status === "pending" ? " · paciente informou que aplicou" : ""}.</p> : null}
        {(d?.statements.length ?? 0) > 0 && active.length > 0 ? <p className="text-muted-foreground">{d?.statements.length} relato(s) esperando conferência.</p> : null}
      </CardContent>
    </Card>
  );
}
