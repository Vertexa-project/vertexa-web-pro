
import { pdf } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";

import type { PrintableEncounter } from "@/lib/api/patientHistory";
import { DEFAULT_SECTIONS } from "../../../supabase/functions/_shared/clinical/template";
import { groupEntries, HistoryPrintDoc } from "./HistoryPrint";
import { buildHistoryPrintData, historyPrintFilename, type EncounterMeta } from "./historyPrintModel";
import { registerDiskFonts } from "./preview/diskFonts";

registerDiskFonts();

const enc = (id: string, started_at: string, value: string, demo = false): PrintableEncounter => ({
  id, started_at, finalized_at: started_at, is_demo: demo, template_snapshot: { name: "Modelo", sections: DEFAULT_SECTIONS } as never,
  fields: value ? { "objetivo.queixa_principal": { value, sources: [], locked: false } } : {},
  addenda: id === "e2" ? [{ id: "a", encounter_id: id, text: "Adendo fictício", created_at: "2026-12-03T10:00:00.000Z", author: "Dra. Teste" }] : [],
});
const meta = new Map<string, EncounterMeta>([
  ["e1", { professional: "Profissional Fictício", kindLabel: "Consulta inicial", templateName: "Prontuário padrão" }],
  ["e2", { professional: null, kindLabel: "Retorno", templateName: null }],
]);
const data = buildHistoryPrintData({
  patientName: "Paciente Fictício", clinicName: "Clínica Fictícia", periodText: "Todo o período",
  encounters: [enc("e2", "2026-12-02T13:00:00.000Z", "", true), enc("e1", "2026-11-13T14:00:00.000Z", "Cansaço\nInchaço")],
  meta, now: new Date("2026-12-09T12:00:00.000Z"),
});

describe("PDF 'Imprimir atendimentos'", () => {
  it("um atendimento após o outro, do mais antigo ao mais novo, só com campos preenchidos", () => {
    expect(data.entries.map((e) => e.professional)).toEqual(["Profissional Fictício", ""]);
    expect(data.entries[0].model).toBe("Consulta inicial · Prontuário padrão");
    expect(data.entries[0].sections[0].rows[0]).toEqual({ label: expect.stringContaining("Queixa principal"), lines: ["Cansaço", "Inchaço"] });
    expect(data.entries[1].sections).toEqual([]);
    expect(data.entries[1].addenda[0]).toMatchObject({ author: "Dra. Teste", text: "Adendo fictício" });
    expect(data.demoCount).toBe(1);
    expect(historyPrintFilename("Ana Fictícia", new Date("2026-12-09T12:00:00Z"))).toBe("atendimentos-ana-ficticia-2026-12-09.pdf");
  });
  it("blocos de páginas: atendimento longo abre bloco, curtos dividem, ordem e numeração seguem (D262)", () => {
    const entry = (rows: number) => ({ ...data.entries[0], addenda: [], sections: [{ title: "S", rows: Array.from({ length: rows }, () => ({ label: "a", lines: ["b"] })) }] });
    const g = groupEntries([entry(5), entry(5), entry(60), entry(5)]);
    expect(g.map((x) => x.map((y) => y.n))).toEqual([[1, 2], [3], [4]]);
    expect(groupEntries([])).toEqual([[]]);
  });
  it("gera PDF válido, com e sem marca da clínica", async () => {
    for (const brand of [null, { logoUri: null, color: "#336699" }]) {
      const buf = await pdf(<HistoryPrintDoc data={data} brand={brand} />).toBuffer();
      const chunks: Buffer[] = [];
      for await (const c of buf as unknown as AsyncIterable<Buffer>) chunks.push(Buffer.from(c));
      const bytes = Buffer.concat(chunks);
      expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
      expect(bytes.length).toBeGreaterThan(1500);
    }
  });
});
