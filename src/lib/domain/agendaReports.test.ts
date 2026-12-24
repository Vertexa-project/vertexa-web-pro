import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { agendaTabsFor } from "./agendaOnline";
import {
  canceledCount, dayLabel, indicators, listColumns, periodRows, statusText, moneyOrDash, periodText, presetRange, rangeError, rateText, reportFileName, summarySheets, todayBR, type ReportListRow, type ReportSummary,
} from "./agendaReports";
import { reportExtras, rowExtras } from "./agendaReports.fixtures";
import { toCsv, toXlsxSheets, xlsxSheet } from "./tableExport";

const summary = (can_values: boolean): ReportSummary => ({
  can_values, from: "2026-12-01", to: "2026-12-31", ...reportExtras(can_values),
  totals: { total: 10, realizada: 7, faltou: 1, cancelada_profissional: 1, cancelada_paciente: 1, a_vir: 2, sem_desfecho: 1, em_consulta: 0, realizada_sem_servico: 1, no_show_rate: 12.5, cancel_rate: 20, earned_cents: can_values ? 145000 : null, forecast_cents: can_values ? 55000 : null },
  by_unit: [{ id: "u1", name: "Consultório", total: 6, consultas: 5, a_vir: 0, realizada: 5, faltou: 1, cancelada_profissional: 0, cancelada_paciente: 0, earned_cents: can_values ? 120000 : null, forecast_cents: can_values ? 30000 : null }],
  by_service: [{ id: "s1", name: "Clínica Médica", total: 8, consultas: 5, a_vir: 0, realizada: 5, faltou: 1, canceladas: 2, earned_cents: can_values ? 145000 : null }],
  by_day: [{ day: "2026-12-01", total: 8, consultas: 5, a_vir: 0, realizada: 5, faltou: 1, canceladas: 2, earned_cents: can_values ? 115000 : null }],
});
const row: ReportListRow = { ...rowExtras, id: "a1", starts_at: "2026-12-01T02:30:00Z", patient_name: "Mariana Teste", unit_name: "Telemedicina", service_name: "Clínica Médica", situation: "realizada", value_cents: 70000 };

describe("relatórios da agenda — domínio", () => {
  it("atalhos de período em dias de Brasília (mês atual inteiro, mês anterior, 7 dias)", () => {
    expect(presetRange("mes", "2026-12-10")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(presetRange("mes_anterior", "2026-12-10")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(presetRange("mes_anterior", "2027-01-05")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(presetRange("mes_anterior", "2028-03-31")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(presetRange("7d", "2026-12-10")).toEqual({ from: "2026-12-04", to: "2026-12-10" });
    expect(presetRange("7d", "2026-01-03")).toEqual({ from: "2025-12-28", to: "2026-01-03" });
  });
  it("hoje vale em Brasília, não em UTC (01:30 UTC ainda é o dia anterior)", () => {
    expect(todayBR(new Date("2026-12-10T01:30:00Z"))).toBe("2026-12-09");
    expect(todayBR(new Date("2026-12-10T03:00:00Z"))).toBe("2026-12-10");
  });
  it("valida o período: datas e ordem, sem limite de tamanho; 'todas' não pede data", () => {
    expect(rangeError("2026-12-01", "2026-12-31")).toBeNull();
    expect(rangeError("", "2026-12-31")).toMatch(/duas datas/);
    expect(rangeError("2026-12-10", "2026-12-01")).toMatch(/igual ou depois/);
    expect(rangeError("2020-01-01", "2026-12-31")).toBeNull();
    expect(rangeError("", "")).toBeNull();
    expect(rangeError("2026-01-01", "2026-12-31")).toBeNull();
  });
  it("textos: taxa, dinheiro, período, dia e cancelamentos", () => {
    expect(rateText(12.5)).toBe("12,5%"); expect(rateText(20)).toBe("20%"); expect(rateText(null)).toBe("—");
    expect(moneyOrDash(null)).toBe("—"); expect(moneyOrDash(145000).replace(/\s/g, " ")).toBe("R$ 1.450,00");
    expect(periodText("2026-12-01", "2026-12-31")).toBe("01/12/2026 a 31/12/2026"); expect(periodText("2026-12-01", "2026-12-01")).toBe("01/12/2026");
    expect(dayLabel("2026-12-10")).toBe("qui, 10/12");
    expect(canceledCount({ cancelada_profissional: 1, cancelada_paciente: 2 })).toBe(3);
    expect(reportFileName("2026-12-01", "2026-12-31")).toBe("relatorio-agenda-2026-12-01-a-2026-12-31");
  });
  it("planilha da lista: data/hora de Brasília, só campos não clínicos; sem a coluna Valor quando a pessoa não vê valores", () => {
    const csv = toCsv(listColumns(true), [row]).slice(1).trimEnd().split("\r\n");
    expect(csv[0]).toBe("Data;Hora;Paciente;Serviço;Local;Profissional;Valor (R$);Pagamento;Origem;Status");
    expect(csv[1]).toBe("30/11/2026;23:30;Mariana Teste;Clínica Médica;Telemedicina;Profissional Fictícia;700,00;sem registro;Painel;Realizada");
    const semValor = toCsv(listColumns(false), [{ ...row, value_cents: null }]).slice(1).trimEnd().split("\r\n");
    expect(semValor[0]).toBe("Data;Hora;Paciente;Serviço;Local;Profissional;Origem;Status");
    expect(semValor[1]).not.toMatch(/700/);
  });
  it("XLSX do resumo: abas Resumo, Por local, Por serviço, Por dia e Consultas; Recepção não leva nenhuma coluna ou linha de valor", () => {
    const build = (v: boolean) => {
      const files = unzipSync(toXlsxSheets([...summarySheets(summary(v), { unitName: "Todos os locais", professionalName: "Todos os profissionais" }), xlsxSheet("Consultas", listColumns(v), [{ ...row, value_cents: v ? 70000 : null }])]));
      const wb = strFromU8(files["xl/workbook.xml"]);
      const text = Object.keys(files).filter((k) => k.startsWith("xl/worksheets/")).map((k) => strFromU8(files[k])).join("");
      return { wb, text, names: Object.keys(files).filter((k) => k.startsWith("xl/worksheets/")).length };
    };
    const full = build(true);
    expect(full.names).toBe(7);
    for (const n of ["Resumo", "Por local", "Por serviço", "Por dia da semana", "Frequência", "Por dia", "Consultas"]) expect(full.wb).toContain(`name="${n}"`);
    expect(full.text).toContain("Receita estimada"); expect(full.text).toContain("Taxa de falta"); expect(full.text).toContain("12,5%"); expect(full.text).toContain("2 de 5 pacientes");
    const rec = build(false);
    expect(rec.text).not.toMatch(/Ganhos|Valor das|Previsto|Receita|sem cobrança|Valor \(R\$\)|Pagamento|700|1\.450|2\.150|145000/);
    expect(rec.text).toContain("Taxa de retorno");
  });
  it("períodos de 3 e 12 meses terminam hoje; todas não manda data", () => {
    expect(presetRange("3m", "2026-12-24")).toEqual({ from: "2026-09-25", to: "2026-12-24" });
    expect(presetRange("12m", "2026-12-24")).toEqual({ from: "2025-12-25", to: "2026-12-24" });
    expect(presetRange("3m", "2027-05-31")).toEqual({ from: "2027-03-01", to: "2027-05-31" });
    expect(presetRange("todas", "2026-12-24")).toEqual({ from: "", to: "" });
    expect(periodText(null, null)).toBe("Todas as datas"); expect(reportFileName("", "")).toBe("relatorio-agenda-todas");
  });
  it("sem dado escreve 'sem registro', nunca 0%", () => {
    const empty = summary(true);
    empty.indicators = { ...empty.indicators, consultas: 0, pacientes: 0, voltaram: 0, return_rate: null, median_days: null, revenue_cents: null, free_count: null };
    empty.totals = { ...empty.totals, realizada: 0, faltou: 0, no_show_rate: null, forecast_cents: null };
    empty.messages = { sent: 0, answered: null, return_cycles: 0, recovered: null };
    const by = Object.fromEntries(indicators(empty).map((i) => [i.key, i.value]));
    for (const k of ["taxa", "mediana", "frequencia", "receita", "gratis", "previsto", "faltas", "mensagens", "recuperados"]) expect(by[k]).toBe("sem registro");
    expect(JSON.stringify(indicators(empty))).not.toMatch(/(^|[^\d])0%/);
    const um = { ...empty, indicators: { ...empty.indicators, primeiras: 1, retornos: 1, pacientes: 1, voltaram: 1, return_rate: 100 }, totals: { ...empty.totals, a_vir: 1 } };
    const hint = Object.fromEntries(indicators(um).map((i) => [i.key, i.hint]));
    expect(hint.consultas).toBe("1 primeira · 1 retorno · 1 ainda vai acontecer");
    expect(hint.taxa).toBe("1 de 1 paciente com 2 ou mais consultas");
  });
  it("sem desfecho e agrupamento por mês quando há muitos dias", () => {
    expect(statusText({ situation: "agendada", upcoming: false })).toBe("Sem desfecho");
    expect(statusText({ situation: "agendada", upcoming: true })).not.toBe("Sem desfecho");
    const days = Array.from({ length: 70 }, (_, i) => ({ day: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), total: 1, consultas: 1, a_vir: 0, realizada: 1, faltou: 0, canceladas: 0, earned_cents: 100 }));
    const grouped = periodRows(days);
    expect(grouped.byMonth).toBe(true); expect(grouped.rows.map((r) => [r.day, r.total, r.earned_cents])).toEqual([["2026-01", 31, 3100], ["2026-02", 28, 2800], ["2026-03", 11, 1100]]);
    expect(periodRows(days.slice(0, 62)).byMonth).toBe(false); expect(days[0].total).toBe(1);
  });
  it("aba Relatórios só para quem o servidor liberou", () => {
    const nomes = (a: Parameters<typeof agendaTabsFor>[0]) => agendaTabsFor(a, 0).map((t) => t.label);
    expect(nomes({ can_manage: true, can_config_own: true, can_report: true }).at(-1)).toBe("Relatórios");
    expect(nomes({ can_manage: false, can_config_own: false, can_report: true })).toEqual(["Agenda", "Relatórios"]);
    expect(nomes({ can_manage: false, can_config_own: true })).not.toContain("Relatórios");
    expect(nomes(undefined)).toEqual(["Agenda"]);
  });
});
