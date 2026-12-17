import { describe, expect, it } from "vitest";

import { validateWeighings as web } from "@/lib/pdf/dataRules";
import { lastValidatedWeight, validateWeighings as edge } from "./weight";

// A regra existe em dois lugares (web e edge function); este teste obriga as duas a decidir igual.
const SERIES = [
  [{ date: "2026-05-29", weight: 70.8 }, { date: "2026-07-08", weight: 78.4 }, { date: "2026-08-17", weight: 78.4 }, { date: "2026-08-27", weight: 68.9 }],
  [{ date: "2026-05-29", weight: 70.8 }, { date: "2026-07-08", weight: 78.4, source: "assessment" }, { date: "2026-08-17", weight: 78.4, source: "assessment" }, { date: "2026-08-27", weight: 68.9 }],
  [{ date: "2026-09-21", weight: 117.5, source: "assessment" }, { date: "2026-09-23", weight: 117 }, { date: "2026-11-16", weight: 115 }, { date: "2026-12-07", weight: 108 }],
  [{ date: "2026-06-20", weight: 70.8 }, { date: "2026-07-08", weight: 78.4, source: "assessment" }, { date: "2026-07-12", weight: 70.5 }, { date: "2026-08-17", weight: 78.4, source: "assessment" }, { date: "2026-09-10", weight: 68.9 }, { date: "2026-09-15", weight: 70.3 }],
  [{ date: "2026-07-01", weight: 70.2 }, { date: "2026-07-01", weight: 70.6, source: "assessment" }],
  [{ date: "2026-05-01", weight: 90 }, { date: "2026-07-01", weight: 85 }, { date: "2026-08-31", weight: 80 }],
  [{ date: "2026-10-05", weight: 80.8 }, { date: "2026-10-05", weight: 80.8 }],
];

describe("pesagem validada do pedido de exames", () => {
  it("a cópia da edge function decide igual à regra do PDF em todas as séries", () => {
    for (const s of SERIES) {
      expect(edge(s).items.map((i) => [i.date, i.weight, i.status])).toEqual(web(s).items.map((i) => [i.date, i.weight, i.status]));
    }
  });
  it("regra do guia (salto > 5% e > 0,15 kg/dia contra a última validada): 78,4 de 17/08 vale (80 dias depois de 70,8) e 68,9 de 27/08 não", () => {
    expect(lastValidatedWeight(SERIES[0]!)).toEqual({ kg: 78.4, date: "2026-08-17" });
    expect(lastValidatedWeight(SERIES[1]!)).toEqual({ kg: 78.4, date: "2026-08-17" });
  });
  it("série com avaliações de 78,4: a última validada é 70,3 kg de 15/09", () => {
    expect(lastValidatedWeight(SERIES[3]!)).toEqual({ kg: 70.3, date: "2026-09-15" });
  });
  it("sem pesagem nenhuma devolve null", () => {
    expect(lastValidatedWeight([])).toBeNull();
  });
});
