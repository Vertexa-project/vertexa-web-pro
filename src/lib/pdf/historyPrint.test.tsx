import path from "node:path";

import { Font, pdf } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";

import type { PrintableEncounter } from "@/lib/api/patientHistory";
import { DEFAULT_SECTIONS } from "../../../supabase/functions/_shared/clinical/template";
import { HistoryPrintDoc } from "./HistoryPrint";
import { buildHistoryPrintData, historyPrintFilename, type EncounterMeta } from "./historyPrintModel";

// Mesmas famílias do registerReportFonts, com os .woff direto do disco (o import do Vite vira URL e não existe no runner).
const fontFile = (pkg: string, f: string) => path.join(process.cwd(), "node_modules", "@fontsource", pkg, "files", f);
Font.register({ family: "Inter", fonts: [400, 500, 600, 700].map((w) => ({ src: fontFile("inter", `inter-latin-${w}-normal.woff`), fontWeight: w })) });
Font.register({ family: "PlusJakarta", fonts: [600, 700, 800].map((w) => ({ src: fontFile("plus-jakarta-sans", `plus-jakarta-sans-latin-${w}-normal.woff`), fontWeight: w })) });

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
    expect(data.entries.map((e) => e.professional)).toEqual(["Profissional Fictício", "—"]);
    expect(data.entries[0].model).toBe("Consulta inicial · Prontuário padrão");
    expect(data.entries[0].sections[0].rows[0]).toEqual({ label: expect.stringContaining("Queixa principal"), lines: ["Cansaço", "Inchaço"] });
    expect(data.entries[1].sections).toEqual([]);
    expect(data.entries[1].addenda[0]).toMatchObject({ author: "Dra. Teste", text: "Adendo fictício" });
    expect(data.demoCount).toBe(1);
    expect(historyPrintFilename("Ana Fictícia", new Date("2026-12-09T12:00:00Z"))).toBe("atendimentos-ana-ficticia-2026-12-09.pdf");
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
