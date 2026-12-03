import { Mountain } from "lucide-react";

import { ErrorState } from "@/components/feedback/ErrorState";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useExpedicoesAccess } from "@/hooks/useExpedicoesAccess";
import { useExpeditionsStats } from "@/hooks/useExpedicoesPainel";
import { fmtDay, metersText } from "@/lib/domain/expedicoes";

function Stat({ label, value, testid }: { label: string; value: number; testid: string }) {
  return (
    <Card><CardContent className="p-4">
      <p className="text-2xl font-semibold text-foreground" data-testid={testid}>{value.toLocaleString("pt-BR")}</p>
      <p className="text-sm text-muted-foreground">{label}</p>
    </CardContent></Card>
  );
}

/** Expedições › Acompanhamento: números AGREGADOS da clínica (sem nome de paciente, sem ranking): inscritos, subindo, concluídos, cordadas e dias cumpridos. */
export function ExpedicoesAcompanhamentoPage() {
  const { clinicId, loading: loadingAccess, allowed } = useExpedicoesAccess();
  const stats = useExpeditionsStats(clinicId, allowed && !loadingAccess);

  if (!loadingAccess && !allowed) {
    return (
      <div className="space-y-6">
        <PageHeader title="Acompanhamento" description="Participação nas Expedições." />
        <p className="text-sm text-muted-foreground" role="note">Esta área é só para a equipe clínica e a gestão da clínica.</p>
      </div>
    );
  }
  const d = stats.data;
  const pct = d ? Math.min(100, Math.round((d.collective.meters / Math.max(1, d.collective.goal)) * 100)) : 0;
  return (
    <div className="min-w-0 space-y-6">
      <PageHeader title="Acompanhamento" description="Como os pacientes da clínica estão subindo. São números da clínica inteira: nomes e fotos ficam com o paciente e a equipe." />
      {loadingAccess || stats.isLoading ? (
        <div className="space-y-3" data-testid="stats-loading">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}</div>
      ) : stats.isError || !d ? (
        <ErrorState onRetry={() => stats.refetch()} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5" data-testid="totals">
            <Stat label="Pacientes participando" value={d.totals.patients} testid="t-patients" />
            <Stat label="Subindo agora" value={d.totals.active_patients} testid="t-active" />
            <Stat label="Cordadas ativas" value={d.totals.cordadas_active} testid="t-cordadas" />
            <Stat label="Dias cumpridos · 7 dias" value={d.totals.days_7} testid="t-days7" />
            <Stat label="Dias cumpridos · 30 dias" value={d.totals.days_30} testid="t-days30" />
          </div>

          <Card data-testid="collective"><CardContent className="space-y-2 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-medium text-foreground">Cume Coletivo do mês</h2>
              {d.collective.reached && <Badge tone="success" data-testid="collective-reached">Meta batida</Badge>}
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Meta coletiva do mês" aria-valuemin={0} aria-valuemax={d.collective.goal} aria-valuenow={Math.min(d.collective.meters, d.collective.goal)}>
              <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
            </div>
            <p className="text-sm text-muted-foreground" data-testid="collective-text">
              {metersText(d.collective.meters)} de {metersText(d.collective.goal)} · {d.collective.contributors === 1 ? "1 paciente contribuiu" : `${d.collective.contributors} pacientes contribuíram`}
              {d.collective.reached ? ". Quem contribuiu ganhou o selo Cume Coletivo." : `. Faltam ${metersText(d.collective.remaining)}.`}
            </p>
          </CardContent></Card>

          <section aria-labelledby="by-exp" className="space-y-3">
            <h2 id="by-exp" className="text-base font-medium text-foreground">Por expedição</h2>
            {d.items.length === 0 ? (
              <Card><CardContent className="flex flex-col items-center gap-2 py-10 text-center" data-testid="stats-empty">
                <Mountain className="h-8 w-8 text-muted-foreground" aria-hidden />
                <p className="text-sm font-medium text-foreground">Ainda não há participação.</p>
                <p className="max-w-md text-sm text-muted-foreground">Quando os pacientes entrarem em uma expedição, os números aparecem aqui.</p>
              </CardContent></Card>
            ) : (
              <ul className="space-y-3" aria-label="Participação por expedição" data-testid="stats-list">
                {d.items.map((i) => (
                  <li key={i.expedition_id}>
                    <Card data-testid="stats-item"><CardContent className="space-y-3 p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="min-w-0 break-words text-sm font-semibold text-foreground" data-testid="stats-title">{i.title}</h3>
                        {i.from_clinic && <Badge tone="info">Da clínica</Badge>}
                        {!i.is_active && <Badge tone="warning">Arquivada</Badge>}
                        {i.window_start && i.window_end && <span className="text-xs text-muted-foreground">{fmtDay(i.window_start)} a {fmtDay(i.window_end)}</span>}
                      </div>
                      <dl className="grid grid-cols-3 gap-x-3 gap-y-2 text-sm sm:grid-cols-6">
                        {([["Inscritos", i.enrolled, "enrolled"], ["Subindo", i.active, "active"], ["Concluídos", i.completed, "completed"], ["Cordadas", i.cordadas, "cordadas"], ["Dias · 7", i.days_7, "days7"], ["Dias · 30", i.days_30, "days30"]] as const).map(([label, value, key]) => (
                          <div key={key} className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium text-foreground" data-testid={`s-${key}`}>{value}</dd></div>
                        ))}
                      </dl>
                    </CardContent></Card>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
