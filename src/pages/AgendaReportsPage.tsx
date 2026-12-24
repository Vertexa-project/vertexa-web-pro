// Agenda › Relatórios (Quadro #2570 · E6 e #3428 · C22): consultas e estatísticas por período, local e profissional, com download e ferramentas do administrador.
// Os números vêm prontos de uma RPC (ag_report_summary); a Recepção recebe só as contagens (o servidor devolve os valores como null).
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { BarChart3, CalendarCheck, CalendarX2, CheckCircle2, CircleHelp, Clock, Download, Gift, Loader2, MessageSquare, Percent, Repeat, ShieldAlert, Undo2, UserX, Users, Wallet, type LucideIcon } from "lucide-react";

import { AgendaTabs } from "@/components/agenda/AgendaTabs";
import { ReportTools } from "@/components/agenda/reports/ReportTools";
import { StatCard } from "@/components/dashboard/StatCard";
import { EmptyState } from "@/components/feedback/EmptyState";
import { ErrorState } from "@/components/feedback/ErrorState";
import { LoadingState } from "@/components/feedback/LoadingState";
import { Field, FinTable, NativeSelect } from "@/components/fin/FinUi";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAgendaAccess, useAgendaRequests } from "@/hooks/useAgendaOnline";
import { useAgendaReport, useReportProfessionals } from "@/hooks/useAgendaReports";
import { useLocations } from "@/hooks/useAgendaE2";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { getAgendaReportList, REPORT_NONE } from "@/lib/api/agendaReports";
import { agendaTabsFor } from "@/lib/domain/agendaOnline";
import {
  PRESET_LABEL, dateBRText, dayLabel, definitionsFor, indicators, isPreset, listColumns, moneyOrDash, monthLabel, periodRows, periodText, presetRange, rangeError, reportFileName, summarySheets, todayBR, weekdayRows,
  type IndicatorKey, type PeriodPreset, type ReportFilters,
} from "@/lib/domain/agendaReports";
import { CSV_MIME, XLSX_MIME, downloadBlob, toCsv, toXlsxSheets, xlsxSheet } from "@/lib/domain/tableExport";
import { cn } from "@/lib/utils";

const PRESETS: PeriodPreset[] = ["7d", "mes", "mes_anterior", "3m", "12m", "todas", "personalizado"];
const ICONS: Record<IndicatorKey, LucideIcon> = { consultas: CalendarCheck, taxa: Percent, mediana: Clock, frequencia: Users, receita: Wallet, gratis: Gift, previsto: Wallet, realizadas: CheckCircle2, sem_desfecho: CircleHelp, faltas: UserX, canceladas: CalendarX2, mensagens: MessageSquare, recuperados: Undo2 };
type Kind = "xlsx" | "csv" | "pdf";

export function AgendaReportsPage() {
  const { data: me } = useCurrentProfessional();
  const clinicId = me?.clinicId ?? null;
  const access = useAgendaAccess(clinicId);
  const a = access.data;
  const allowed = a?.can_report === true;
  const open = useAgendaRequests(a?.can_manage ? clinicId : null);
  const tabs = useMemo(() => agendaTabsFor(a, open.data?.length ?? 0), [a, open.data]);
  const locations = useLocations(allowed ? clinicId : null).data ?? [];
  const prosQuery = useReportProfessionals(allowed ? clinicId : null);
  const pros = useMemo(() => prosQuery.data ?? [], [prosQuery.data]);
  const activePros = useMemo(() => pros.filter((p) => p.active).map((p) => ({ id: p.id, fullName: p.name })), [pros]);

  const today = useMemo(() => todayBR(), []);
  const [params] = useSearchParams();
  const fromLink = params.get("periodo");
  const [preset, setPreset] = useState<PeriodPreset>(isPreset(fromLink) ? fromLink : "mes");
  const [custom, setCustom] = useState(() => presetRange("mes", today));
  const [unitId, setUnitId] = useState("");
  const [proId, setProId] = useState("");
  const range = preset === "personalizado" ? custom : presetRange(preset, today);
  const emptyCustom = preset === "personalizado" && (!custom.from || !custom.to);
  const filters: ReportFilters = { from: range.from, to: range.to, unitId: unitId || null, professionalId: proId || null };
  const rangeProblem = emptyCustom ? "Informe as duas datas do período." : rangeError(filters.from, filters.to);
  const report = useAgendaReport(allowed && !emptyCustom ? clinicId : null, filters);
  const [busy, setBusy] = useState<Kind | null>(null);
  // Números na tela: prepara o gerador do PDF com a página parada, para o clique não esperar por ele.
  const ready = Boolean(report.data);
  useEffect(() => {
    if (!ready) return;
    const id = window.setTimeout(() => { void import("@/lib/pdf/generateAgendaReportPdf").then((m) => m.warmAgendaReportPdf()).catch(() => undefined); }, 600);
    return () => window.clearTimeout(id);
  }, [ready]);
  const [exportError, setExportError] = useState<string | null>(null);

  // só aparece quando existe consulta assim no período (ou já está escolhida)
  const hasNoUnit = unitId === REPORT_NONE || (report.data?.by_unit.some((u) => u.id === null) ?? false);
  const unitName = unitId === REPORT_NONE ? "Sem local" : locations.find((l) => l.id === unitId)?.name ?? "Todos os locais";
  const proName = pros.find((p) => p.id === proId)?.name ?? "Todos os profissionais";

  async function exportAs(kind: Kind) {
    const s = report.data;
    if (!s || !clinicId) return;
    setBusy(kind); setExportError(null);
    try {
      const base = reportFileName(filters.from, filters.to);
      if (kind === "pdf") {
        const [list, { buildAgendaReportPdf }] = await Promise.all([getAgendaReportList(clinicId, filters), import("@/lib/pdf/generateAgendaReportPdf")]);
        downloadBlob(await buildAgendaReportPdf({ summary: s, unitName, professionalName: proName, list }), `${base}.pdf`, "application/pdf");
        if (list.truncated) setExportError("A lista foi cortada em 20.000 consultas. Escolha um período menor para ter todas.");
      } else {
        const list = await getAgendaReportList(clinicId, filters);
        const cols = listColumns(list.can_values);
        if (kind === "csv") downloadBlob(toCsv(cols, list.rows), `${base}.csv`, CSV_MIME);
        else downloadBlob(toXlsxSheets([...summarySheets(s, { unitName, professionalName: proName }), xlsxSheet("Agendamentos", cols, list.rows)]) as BlobPart, `${base}.xlsx`, XLSX_MIME);
        if (list.truncated) setExportError("A lista foi cortada em 20.000 consultas. Escolha um período menor para ter todas.");
      }
    } catch {
      setExportError("Não foi possível gerar o arquivo agora. Tente de novo.");
    } finally { setBusy(null); }
  }

  const head = <PageHeader title="Agenda" description="Consultas e estatísticas por período, local e profissional." />;
  if (access.isLoading || !clinicId) return <div className="space-y-6">{head}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Verificando seu acesso…</CardContent></Card></div>;
  if (!allowed) return <div className="space-y-6">{head}<AgendaTabs tabs={tabs} /><Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><ShieldAlert className="h-5 w-5 shrink-0" aria-hidden />Seu perfil não acessa os relatórios da agenda.</CardContent></Card></div>;

  const s = report.data; const t = s?.totals; const v = s?.can_values === true;
  const days = s ? periodRows(s.by_day) : null;
  return (
    <div className="min-w-0 space-y-6">
      {head}
      <AgendaTabs tabs={tabs} />

      <section aria-label="Filtros do relatório" className="min-w-0 space-y-3">
        <div role="group" aria-label="Período" className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <Button key={p} type="button" size="sm" variant={preset === p ? "default" : "outline"} aria-pressed={preset === p} onClick={() => setPreset(p)}>{PRESET_LABEL[p]}</Button>
          ))}
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {preset === "personalizado" ? (
            <>
              <Field label="De" htmlFor="rp-from"><Input id="rp-from" type="date" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} /></Field>
              <Field label="Até" htmlFor="rp-to"><Input id="rp-to" type="date" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} /></Field>
            </>
          ) : null}
          <Field label="Local" htmlFor="rp-unit">
            <NativeSelect id="rp-unit" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
              <option value="">Todos os locais</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              {hasNoUnit ? <option value={REPORT_NONE}>Sem local</option> : null}
            </NativeSelect>
          </Field>
          <Field label="Profissional" htmlFor="rp-pro">
            <NativeSelect id="rp-pro" value={proId} onChange={(e) => setProId(e.target.value)}>
              <option value="">Todos os profissionais</option>
              {pros.map((p) => <option key={p.id} value={p.id}>{p.active || p.id === REPORT_NONE ? p.name : `${p.name} (não atende)`}</option>)}
            </NativeSelect>
            {prosQuery.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar os profissionais. <button type="button" className="underline" onClick={() => void prosQuery.refetch()}>Tentar de novo</button></p> : null}
          </Field>
        </div>
        <p className="text-sm text-muted-foreground">Período: {periodText(filters.from || null, filters.to || null)} · horário de Brasília</p>
        {rangeProblem ? <p role="alert" className="text-sm text-destructive">{rangeProblem}</p> : null}
      </section>

      {rangeProblem ? null : report.isLoading ? <LoadingState /> : report.isError || !s || !t ? <ErrorState onRetry={() => void report.refetch()} /> : t.total === 0 ? (
        <EmptyState icon={BarChart3} title="Nenhuma consulta neste período" description="Mude o período, o local ou o profissional para ver os números." />
      ) : (
        <>
          <section aria-label="Resumo do período" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {indicators(s).map((i) => <StatCard key={i.key} icon={ICONS[i.key] ?? Repeat} label={i.label} value={i.value} hint={i.hint} compact={i.value.length > 6} />)}
          </section>
          {!v ? <p className="text-sm text-muted-foreground">Seu perfil vê as contagens; os valores ficam com o Gestor, o Financeiro e o Admin.</p> : null}

          <div role="group" aria-label="Exportar" className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-muted-foreground">Exportar:</span>
            {(["xlsx", "csv", "pdf"] as Kind[]).map((k) => (
              <Button key={k} type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => void exportAs(k)}>
                {busy === k ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />} {k === "xlsx" ? "Planilha (Excel)" : k === "csv" ? "CSV" : "PDF com gráficos"}
              </Button>
            ))}
          </div>
          {exportError ? <p role="alert" className="text-sm text-destructive">{exportError}</p> : null}

          <h2 className="font-display text-lg font-medium">Por local</h2>
          <FinTable label="Consultas por local" rows={s.by_unit} rowKey={(r) => r.id ?? "sem-local"} columns={[
            { header: "Local", role: "title", cell: (r) => r.name },
            { header: "Consultas", cell: (r) => r.consultas }, { header: "Por vir", cell: (r) => r.a_vir }, { header: "Realizadas", cell: (r) => r.realizada }, { header: "Faltas", cell: (r) => r.faltou },
            { header: "Canceladas", cell: (r) => `${r.cancelada_profissional + r.cancelada_paciente} (${r.cancelada_profissional} prof. · ${r.cancelada_paciente} pac.)` },
            ...(v ? [{ header: "Valor das realizadas", cell: (r: typeof s.by_unit[number]) => moneyOrDash(r.earned_cents), className: "text-right", headClassName: "text-right" }, { header: "Previsto", cell: (r: typeof s.by_unit[number]) => moneyOrDash(r.forecast_cents), className: "text-right", headClassName: "text-right" }] : []),
          ]} />

          <h2 className="font-display text-lg font-medium">Por serviço</h2>
          <FinTable label="Consultas por serviço" rows={s.by_service} rowKey={(r) => r.id ?? "sem-servico"} columns={[
            { header: "Serviço", role: "title", cell: (r) => r.name },
            { header: "Consultas", cell: (r) => r.consultas }, { header: "Por vir", cell: (r) => r.a_vir }, { header: "Realizadas", cell: (r) => r.realizada }, { header: "Faltas", cell: (r) => r.faltou }, { header: "Canceladas", cell: (r) => r.canceladas },
            ...(v ? [{ header: "Valor das realizadas", cell: (r: typeof s.by_service[number]) => moneyOrDash(r.earned_cents), className: "text-right", headClassName: "text-right" }] : []),
          ]} />

          <h2 className="font-display text-lg font-medium">Por dia da semana</h2>
          <FinTable label="Consultas por dia da semana" rows={weekdayRows(s)} rowKey={(r) => r.name} columns={[
            { header: "Dia da semana", role: "title", cell: (r) => r.name }, { header: "Consultas", cell: (r) => r.total },
          ]} />

          <h2 className="font-display text-lg font-medium">{days!.byMonth ? "Por mês" : "Por dia"}</h2>
          <FinTable label={days!.byMonth ? "Consultas por mês" : "Consultas por dia"} rows={days!.rows} rowKey={(r) => r.day} columns={[
            { header: days!.byMonth ? "Mês" : "Dia", role: "title", cell: (r) => days!.byMonth ? monthLabel(r.day) : <span className={cn(r.day === today && "text-brand")}>{dayLabel(r.day)} · {dateBRText(r.day)}</span> },
            { header: "Consultas", cell: (r) => r.consultas }, { header: "Por vir", cell: (r) => r.a_vir }, { header: "Realizadas", cell: (r) => r.realizada }, { header: "Faltas", cell: (r) => r.faltou }, { header: "Canceladas", cell: (r) => r.canceladas },
            ...(v ? [{ header: "Valor das realizadas", cell: (r: typeof s.by_day[number]) => moneyOrDash(r.earned_cents), className: "text-right", headClassName: "text-right" }] : []),
          ]} />

          <ul className="space-y-1 text-xs text-muted-foreground">
            {definitionsFor(v).map((d) => <li key={d}>{d}</li>)}
          </ul>
        </>
      )}

      <ReportTools clinicId={clinicId} professionals={activePros} defaultProfessionalId={me?.id ?? ""} />
    </div>
  );
}
