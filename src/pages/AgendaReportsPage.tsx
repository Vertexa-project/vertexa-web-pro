// Agenda › Relatórios (Quadro #2570 · E6): consultas, faltas, cancelamentos e ganhos estimados por período, local e profissional, com resumo exportável.
// Os números vêm prontos de uma RPC (ag_report_summary); a Recepção recebe só as contagens (o servidor devolve os valores como null).
import { useMemo, useState } from "react";
import { BarChart3, CalendarCheck, CalendarX2, CheckCircle2, Download, Loader2, Percent, ShieldAlert, UserX, Wallet } from "lucide-react";

import { AgendaTabs } from "@/components/agenda/AgendaTabs";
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
import { useAgendaReport } from "@/hooks/useAgendaReports";
import { useLocations } from "@/hooks/useAgendaE2";
import { useClinicProfessionals, useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { getAgendaReportList } from "@/lib/api/agendaReports";
import { agendaTabsFor } from "@/lib/domain/agendaOnline";
import {
  DEFINITIONS, PRESET_LABEL, canceledCount, dateBRText, dayLabel, listColumns, moneyOrDash, periodText, presetRange, rangeError, rateText, reportFileName, summarySheets, todayBR,
  type PeriodPreset, type ReportFilters,
} from "@/lib/domain/agendaReports";
import { CSV_MIME, XLSX_MIME, downloadBlob, toCsv, toXlsxSheets, xlsxSheet } from "@/lib/domain/tableExport";
import { cn } from "@/lib/utils";

const PRESETS: PeriodPreset[] = ["7d", "mes", "mes_anterior", "personalizado"];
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
  const pros = useClinicProfessionals(allowed ? clinicId : null).data ?? [];

  const today = useMemo(() => todayBR(), []);
  const [preset, setPreset] = useState<PeriodPreset>("mes");
  const [custom, setCustom] = useState(() => presetRange("mes", today));
  const [unitId, setUnitId] = useState("");
  const [proId, setProId] = useState("");
  const range = preset === "personalizado" ? custom : presetRange(preset, today);
  const filters: ReportFilters = { from: range.from, to: range.to, unitId: unitId || null, professionalId: proId || null };
  const rangeProblem = rangeError(filters.from, filters.to);
  const report = useAgendaReport(allowed ? clinicId : null, filters);
  const [busy, setBusy] = useState<Kind | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const unitName = locations.find((l) => l.id === unitId)?.name ?? "Todos os locais";
  const proName = pros.find((p) => p.id === proId)?.fullName ?? "Todos os profissionais";

  async function exportAs(kind: Kind) {
    const s = report.data;
    if (!s || !clinicId) return;
    setBusy(kind); setExportError(null);
    try {
      const base = reportFileName(filters.from, filters.to);
      if (kind === "pdf") {
        const list = await getAgendaReportList(clinicId, filters);
        const { buildAgendaReportPdf } = await import("@/lib/pdf/generateAgendaReportPdf");
        downloadBlob(await buildAgendaReportPdf({ summary: s, unitName, professionalName: proName, list }), `${base}.pdf`, "application/pdf");
        if (list.truncated) setExportError("A lista foi cortada em 20.000 consultas. Escolha um período menor para ter todas.");
      } else {
        const list = await getAgendaReportList(clinicId, filters);
        const cols = listColumns(list.can_values);
        if (kind === "csv") downloadBlob(toCsv(cols, list.rows), `${base}.csv`, CSV_MIME);
        else downloadBlob(toXlsxSheets([...summarySheets(s, { unitName, professionalName: proName }), xlsxSheet("Consultas", cols, list.rows)]) as BlobPart, `${base}.xlsx`, XLSX_MIME);
        if (list.truncated) setExportError("A lista foi cortada em 20.000 consultas. Escolha um período menor para ter todas.");
      }
    } catch {
      setExportError("Não foi possível gerar o arquivo agora. Tente de novo.");
    } finally { setBusy(null); }
  }

  const head = <PageHeader title="Agenda" description="Relatórios: consultas, faltas, cancelamentos e ganhos estimados por período e local." />;
  if (access.isLoading || !clinicId) return <div className="space-y-6">{head}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Verificando seu acesso…</CardContent></Card></div>;
  if (!allowed) return <div className="space-y-6">{head}<Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground"><ShieldAlert className="h-5 w-5 shrink-0" aria-hidden />Seu perfil não acessa os relatórios da agenda.</CardContent></Card></div>;

  const s = report.data; const t = s?.totals; const v = s?.can_values === true;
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
            </NativeSelect>
          </Field>
          <Field label="Profissional" htmlFor="rp-pro">
            <NativeSelect id="rp-pro" value={proId} onChange={(e) => setProId(e.target.value)}>
              <option value="">Todos os profissionais</option>
              {pros.map((p) => <option key={p.id} value={p.id}>{p.fullName ?? "Profissional"}</option>)}
            </NativeSelect>
          </Field>
        </div>
        <p className="text-sm text-muted-foreground">Período: {periodText(filters.from, filters.to)} · horário de Brasília</p>
        {rangeProblem ? <p role="alert" className="text-sm text-destructive">{rangeProblem}</p> : null}
      </section>

      {rangeProblem ? null : report.isLoading ? <LoadingState /> : report.isError || !s || !t ? <ErrorState onRetry={() => void report.refetch()} /> : t.total === 0 ? (
        <EmptyState icon={BarChart3} title="Nenhuma consulta neste período" description="Mude o período, o local ou o profissional para ver os números." />
      ) : (
        <>
          <section aria-label="Resumo do período" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard icon={CalendarCheck} label="Consultas no período" value={t.total} hint={t.a_vir > 0 ? `${t.a_vir} ainda vão acontecer` : undefined} />
            <StatCard icon={CheckCircle2} label="Realizadas" value={t.realizada} tone="success" />
            <StatCard icon={UserX} label="Faltas" value={t.faltou} tone="warning" hint={`Taxa de falta ${rateText(t.no_show_rate)}`} />
            <StatCard icon={CalendarX2} label="Canceladas" value={canceledCount(t)} tone="destructive" hint={`${t.cancelada_profissional} pela profissional · ${t.cancelada_paciente} pelo paciente`} />
            <StatCard icon={Percent} label="Taxa de cancelamento" value={rateText(t.cancel_rate)} />
            {v ? <StatCard icon={Wallet} label="Ganhos estimados" value={moneyOrDash(t.earned_cents)} tone="primary" hint="consultas realizadas" /> : null}
            {v ? <StatCard icon={Wallet} label="Previsto" value={moneyOrDash(t.forecast_cents)} hint="agendadas e confirmadas que ainda vão acontecer" /> : null}
          </section>
          {t.sem_desfecho > 0 ? <p className="text-sm text-muted-foreground">{t.sem_desfecho} consulta(s) do período já passaram e ainda estão como agendada ou confirmada: marque realizada ou falta na agenda para entrarem nos números.</p> : null}
          {v && t.realizada_sem_servico > 0 ? <p className="text-sm text-muted-foreground">{t.realizada_sem_servico} consulta(s) realizada(s) sem serviço escolhido entram com valor zero.</p> : null}
          {!v ? <p className="text-sm text-muted-foreground">Seu perfil vê as contagens; os valores ficam com o Gestor, o Financeiro e o Admin.</p> : null}

          <div role="group" aria-label="Exportar" className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-muted-foreground">Exportar:</span>
            {(["xlsx", "csv", "pdf"] as Kind[]).map((k) => (
              <Button key={k} type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => void exportAs(k)}>
                {busy === k ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />} {k === "xlsx" ? "Planilha (Excel)" : k === "csv" ? "CSV" : "PDF do resumo"}
              </Button>
            ))}
          </div>
          {exportError ? <p role="alert" className="text-sm text-destructive">{exportError}</p> : null}

          <h2 className="font-display text-lg font-medium">Por local</h2>
          <FinTable label="Consultas por local" rows={s.by_unit} rowKey={(r) => r.id ?? "sem-local"} columns={[
            { header: "Local", role: "title", cell: (r) => r.name },
            { header: "Consultas", cell: (r) => r.total }, { header: "Realizadas", cell: (r) => r.realizada }, { header: "Faltas", cell: (r) => r.faltou },
            { header: "Canceladas", cell: (r) => `${r.cancelada_profissional + r.cancelada_paciente} (${r.cancelada_profissional} prof. · ${r.cancelada_paciente} pac.)` },
            ...(v ? [{ header: "Ganhos estimados", cell: (r: typeof s.by_unit[number]) => moneyOrDash(r.earned_cents), className: "text-right", headClassName: "text-right" }, { header: "Previsto", cell: (r: typeof s.by_unit[number]) => moneyOrDash(r.forecast_cents), className: "text-right", headClassName: "text-right" }] : []),
          ]} />

          <h2 className="font-display text-lg font-medium">Por serviço</h2>
          <FinTable label="Consultas por serviço" rows={s.by_service} rowKey={(r) => r.id ?? "sem-servico"} columns={[
            { header: "Serviço", role: "title", cell: (r) => r.name },
            { header: "Consultas", cell: (r) => r.total }, { header: "Realizadas", cell: (r) => r.realizada }, { header: "Faltas", cell: (r) => r.faltou }, { header: "Canceladas", cell: (r) => r.canceladas },
            ...(v ? [{ header: "Ganhos estimados", cell: (r: typeof s.by_service[number]) => moneyOrDash(r.earned_cents), className: "text-right", headClassName: "text-right" }] : []),
          ]} />

          <h2 className="font-display text-lg font-medium">Por dia</h2>
          <FinTable label="Consultas por dia" rows={s.by_day} rowKey={(r) => r.day} columns={[
            { header: "Dia", role: "title", cell: (r) => <span className={cn(r.day === today && "text-brand")}>{dayLabel(r.day)} · {dateBRText(r.day)}</span> },
            { header: "Consultas", cell: (r) => r.total }, { header: "Realizadas", cell: (r) => r.realizada }, { header: "Faltas", cell: (r) => r.faltou }, { header: "Canceladas", cell: (r) => r.canceladas },
            ...(v ? [{ header: "Ganhos estimados", cell: (r: typeof s.by_day[number]) => moneyOrDash(r.earned_cents), className: "text-right", headClassName: "text-right" }] : []),
          ]} />

          <ul className="space-y-1 text-xs text-muted-foreground">
            {DEFINITIONS.filter((d) => v || !/^(Ganhos|Previsto)/.test(d)).map((d) => <li key={d}>{d}</li>)}
          </ul>
        </>
      )}
    </div>
  );
}
