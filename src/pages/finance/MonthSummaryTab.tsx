// Financeiro › Resumo do mês (Quadro #3428, E10 C23): receita, custos, repasse, consultas e ocupação por profissional.
// Quem vê o painel financeiro vê a clínica; o profissional vê só a própria linha (o servidor decide).
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, FileDown, Loader2 } from "lucide-react";
import { Link } from "react-router-dom";

import { EmptyState } from "@/components/feedback/EmptyState";
import { ErrorState } from "@/components/feedback/ErrorState";
import { LoadingState } from "@/components/feedback/LoadingState";
import { Field, FinTable } from "@/components/fin/FinUi";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useFinContext } from "@/hooks/useFin";
import { getMonthSummary } from "@/lib/api/monthSummary";
import { canSeeMonthSummary, canSeePayoutRules } from "@/lib/domain/finAccess";
import { formatBRL } from "@/lib/domain/finance";
import { periodLabel } from "@/lib/domain/finClosing";
import { todayIsoBR } from "@/lib/domain/stockMoves";
import { clinicCosts, clinicOccupancy, NOT_PRORATED, occupancy, DONE_HINT, OCCUPANCY_HINT, occupancyVariation, proResult, variation, visibleProfessionals, type MonthSummary, type ProMonth } from "@/lib/domain/monthSummary";
import { NoAccess } from "@/pages/finance/NoAccess";

function Value({ value, note }: { value: ReactNode; note: string }) {
  return (
    <span className="block">
      <span className="block tabular-nums">{value}</span>
      {note ? <span className="block text-xs text-muted-foreground">{note}</span> : null}
    </span>
  );
}
const money = (current: number, previous: number) => <Value value={formatBRL(current)} note={variation(current, previous)} />;
const pctText = (v: number | null) => (v === null ? "Sem horário cadastrado" : `${v}%`);

function Totals({ s }: { s: MonthSummary }) {
  if (!s.clinic) return null;
  const { current: c, previous: p } = s.clinic;
  const occ = clinicOccupancy(s.professionals.map((x) => x.current));
  const before = clinicOccupancy(s.professionals.map((x) => x.previous));
  const cards: [string, ReactNode, string][] = [
    ["Recebido", formatBRL(c.received_cents), variation(c.received_cents, p.received_cents)],
    ["Custos", formatBRL(clinicCosts(c)), variation(clinicCosts(c), clinicCosts(p))],
    ["Repasse", formatBRL(c.repasse_cents), variation(c.repasse_cents, p.repasse_cents)],
    ["Resultado", formatBRL(c.margin_cents), variation(c.margin_cents, p.margin_cents)],
    ["Consultas realizadas", c.consultas, variation(c.consultas, p.consultas)],
    ["Ocupação", pctText(occ), occupancyVariation(occ, before)],
  ];
  return (
    <section aria-label="Totais da clínica" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      {cards.map(([label, value, note]) => (
        <Card key={label}><CardContent className="min-w-0 p-4">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="break-words text-xl font-semibold tabular-nums">{value}</p>
          <p className="text-xs text-muted-foreground">{note}</p>
        </CardContent></Card>
      ))}
    </section>
  );
}

export function MonthSummaryTab() {
  const { clinicId, access, isLoading } = useFinContext();
  const today = todayIsoBR();
  const [period, setPeriod] = useState(today.slice(0, 7));
  const can = canSeeMonthSummary(access);
  const q = useQuery({ queryKey: ["fin", "monthSummary", clinicId, period], queryFn: () => getMonthSummary(clinicId as string, period), enabled: Boolean(clinicId) && can, staleTime: 0 });
  const [pdf, setPdf] = useState<"idle" | "busy" | "error">("idle");
  if (isLoading || !clinicId) return <LoadingState />;
  if (!can) return <NoAccess />;
  const s = q.data;
  const rows = s ? visibleProfessionals(s) : [];
  const own = s?.scope === "own";

  async function download(data: MonthSummary) {
    setPdf("busy");
    try {
      const { downloadMonthSummaryPdf } = await import("@/lib/pdf/generateMonthSummaryPdf");
      await downloadMonthSummaryPdf(data);
      setPdf("idle");
    } catch {
      setPdf("error");
    }
  }

  const rep = (m: ProMonth) => m.repasse_cents ?? 0;
  return (
    <div className="min-w-0 space-y-4">
      <PageHeader title="Resumo do mês" description={own ? "A sua receita, os seus custos e o seu repasse." : "Receita, custos, repasse, consultas e ocupação por profissional."}
        actions={s && !own ? (
          <Button onClick={() => void download(s)} disabled={pdf === "busy"}>
            {pdf === "busy" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <FileDown aria-hidden />} Baixar PDF
          </Button>
        ) : undefined} />
      <Field label="Mês" htmlFor="summary-period" className="w-full sm:w-56">
        <Input id="summary-period" type="month" value={period} max={today.slice(0, 7)} onChange={(e) => e.target.value && setPeriod(e.target.value)} />
      </Field>
      {pdf === "error" ? <p role="alert" className="text-sm text-destructive">Não foi possível gerar o PDF. Tente novamente.</p> : null}
      {q.isError ? <ErrorState onRetry={() => void q.refetch()} /> : !s ? <LoadingState /> : (
        <>
          {s.period === today.slice(0, 7) ? <p role="note" className="rounded-md border bg-muted/40 px-3 py-2 text-sm">Mês em andamento: os números mudam até o fim do mês e são comparados com {periodLabel(s.previous_period).toLowerCase()} inteiro.</p> : null}
          <Totals s={s} />
          {rows.length === 0 ? <EmptyState icon={BarChart3} title="Nada neste mês" description="Aparecem aqui os atendimentos, o repasse e os horários de atendimento cadastrados." /> : (
            <FinTable
              label="Por profissional" rows={rows} rowKey={(r) => r.id}
              columns={[
                { header: "Profissional", role: "title", cell: (r) => r.name },
                { header: "Realizadas", cell: (r) => <Value value={r.current.consultas ?? 0} note={variation(r.current.consultas ?? 0, r.previous.consultas ?? 0)} /> },
                { header: "Ocupação", cell: (r) => <Value value={pctText(occupancy(r.current))} note={occupancyVariation(occupancy(r.current), occupancy(r.previous))} /> },
                { header: "Receita gerada", cell: (r) => money(r.current.revenue_cents ?? 0, r.previous.revenue_cents ?? 0) },
                { header: "Material", cell: (r) => money(r.current.material_cents ?? 0, r.previous.material_cents ?? 0) },
                { header: "Repasse", cell: (r) => money(rep(r.current), rep(r.previous)) },
                ...(own ? [] : [{ header: "Sobra para a clínica", cell: (r: MonthSummary["professionals"][number]) => money(proResult(r.current), proResult(r.previous)) }]),
              ]}
            />
          )}
          <div className="space-y-1 text-xs text-muted-foreground">
            <p>{NOT_PRORATED}</p>
            <p>{DONE_HINT}</p>
            <p>{OCCUPANCY_HINT}</p>
            <p>Antes do fechamento do mês, o repasse é a soma dos lançamentos até agora.</p>
            {canSeePayoutRules(access) ? <p><Link className="inline-block py-2 underline" to="/financeiro/repasse/regras">Percentual por serviço: ver as regras de repasse</Link></p> : null}
          </div>
        </>
      )}
    </div>
  );
}
