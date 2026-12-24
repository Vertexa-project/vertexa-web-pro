// Ferramentas do administrador em Agenda › Relatórios (Quadro #3428 · C22): e-mail mensal, unificar serviços e importar histórico.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

import { HistoryImportCard } from "./HistoryImportCard";
import { ServiceMergeCard } from "./ServiceMergeCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getReportTools, saveReportMail, type ReportTools as Tools } from "@/lib/api/agendaReports";

function MonthlyMail({ clinicId, monthly }: { clinicId: string; monthly: NonNullable<Tools["monthly"]> }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function toggle() {
    setBusy(true); setError(null);
    try { await saveReportMail(clinicId, !monthly.enabled); await qc.invalidateQueries({ queryKey: ["agendaReports", clinicId] }); }
    catch { setError("Não foi possível salvar agora. Tente de novo."); }
    finally { setBusy(false); }
  }
  return (
    <Card>
      <CardContent className="space-y-3 p-4 sm:p-6">
        <h3 className="font-display text-base font-medium">E-mail mensal</h3>
        <p className="text-sm text-muted-foreground">
          No dia 1, um aviso com o link deste relatório vai só para o seu e-mail{monthly.email ? ` (${monthly.email})` : ""}. O e-mail não leva nome de paciente nem valores.
        </p>
        <p className="text-sm font-medium">{monthly.enabled ? "Ligado" : "Desligado"}</p>
        {!monthly.available ? <p className="text-sm text-muted-foreground">Sua conta não está cadastrada como profissional desta clínica.</p>
          : !monthly.email ? <p className="text-sm text-muted-foreground">Seu cadastro não tem e-mail.</p>
            : <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => void toggle()}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : null}{monthly.enabled ? "Desligar e-mail mensal" : "Ligar e-mail mensal"}</Button>}
        {monthly.enabled && !monthly.clinic_email_enabled ? <p className="text-sm text-muted-foreground">O envio de e-mail da clínica está desligado: nada sai até ligar em Comunicação.</p> : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </CardContent>
    </Card>
  );
}

export function ReportTools({ clinicId, professionals, defaultProfessionalId }: { clinicId: string; professionals: Array<{ id: string; fullName: string | null }>; defaultProfessionalId: string }) {
  const tools = useQuery({ queryKey: ["agendaReports", clinicId, "tools"], queryFn: () => getReportTools(clinicId), staleTime: 30_000 });
  if (!tools.data?.is_admin) return null;
  return (
    <section aria-label="Ferramentas do administrador" className="min-w-0 space-y-3">
      <h2 className="font-display text-lg font-medium">Ferramentas do administrador</h2>
      {tools.data.monthly ? <MonthlyMail clinicId={clinicId} monthly={tools.data.monthly} /> : null}
      <ServiceMergeCard clinicId={clinicId} />
      <HistoryImportCard clinicId={clinicId} professionals={professionals} defaultProfessionalId={defaultProfessionalId} />
    </section>
  );
}
