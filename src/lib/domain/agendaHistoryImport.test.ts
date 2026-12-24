// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { mapHistory, parseCents, parseDateTime, parsePayment, parseSituation, readHistoryFile } from "./agendaHistoryImport";
import { toXlsx } from "./tableExport";

const file = (name: string, bytes: Uint8Array) => ({ name, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer });

describe("importar histórico de consultas", () => {
  it("datas, valores, status e pagamento nos formatos das planilhas", () => {
    expect(parseDateTime("5/3/26 14h")).toEqual({ date: "2026-03-05", time: "14:00" });
    expect(parseDateTime("2026-03-05 09:30")).toEqual({ date: "2026-03-05", time: "09:30" });
    expect(parseDateTime("ontem")).toEqual({ date: "ontem", time: "" });
    expect([parseCents("R$ 1.200,50"), parseCents("600"), parseCents("1.200"), parseCents(""), parseCents("isento")]).toEqual([120050, 60000, 120000, null, null]);
    expect(["", "Realizada", "Não compareceu", "Cancelada pelo paciente", "Desmarcada pela clínica", "??"].map(parseSituation))
      .toEqual(["agendada", "realizada", "faltou", "cancelada_paciente", "cancelada_profissional", "desconhecida"]);
    expect(["PIX", "Cartão de crédito", "", "boleto"].map(parsePayment)).toEqual(["pix", "cartao", "", "outro"]);
  });
  it("reconhece as colunas pelo nome, diz o que ignorou e exige Data e Paciente", () => {
    const r = mapHistory([["Data", "Nome do Paciente", "Procedimento", "Unidade", "Observação"], ["05/03/2026", "Pessoa Fictícia", "Consulta", "Manaus", "x"]]);
    expect(r.rows[0]).toMatchObject({ line: 2, date: "2026-03-05", name: "Pessoa Fictícia", service: "Consulta", unit: "Manaus", value_cents: null, situation: "agendada" });
    expect(r.ignored).toEqual(["Observação"]);
    expect(() => mapHistory([["Nome"], ["x"]])).toThrow(/Data e Paciente/);
    expect(() => mapHistory([["Data", "Paciente"]])).toThrow(/pelo menos uma/);
    expect(() => mapHistory([["Data", "Paciente"], ...Array.from({ length: 3001 }, () => ["1/1/2026", "a"])])).toThrow(/3000/);
  });
  it("lê .csv do Excel (;) e .xlsx", async () => {
    const csv = new TextEncoder().encode("Data;Paciente;Valor\n05/03/2026;Pessoa Fictícia;600,00\n");
    expect((await readHistoryFile(file("a.csv", csv))).rows[0]).toMatchObject({ date: "2026-03-05", value_cents: 60000 });
    const xlsx = toXlsx([{ header: "Data", value: (r: string[]) => r[0] }, { header: "Hora", value: (r: string[]) => r[1] }, { header: "Paciente", value: (r: string[]) => r[2] }], [["05/03/2026", "08:15", "Pessoa Fictícia"]]);
    expect((await readHistoryFile(file("a.xlsx", xlsx))).rows[0]).toMatchObject({ date: "2026-03-05", time: "08:15", name: "Pessoa Fictícia" });
    await expect(readHistoryFile(file("a.pdf", csv))).rejects.toThrow(/xlsx ou .csv/);
  });
});
