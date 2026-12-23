import { expect, it } from "vitest";
import { classifyPatient, daysSinceLastRecord } from "./attention";

/** D277 (Quadro #2660): "Sem registro há 0 dias", e registro de ontem à tarde contado como de hoje à 1h da manhã. */
const now = Date.parse("2026-12-23T01:00:00-03:00");
const p = (lastActivityAt: string) => ({ snapshot: null, lastActivityAt, lastWeightAt: lastActivityAt, lastPhotoAt: null, lastWorkoutAt: null });

it("conta o dia do calendário em Brasília", () => {
  expect(daysSinceLastRecord(p("2026-12-22T14:00:00-03:00"), now)).toBe(1);
  expect(daysSinceLastRecord(p("2026-12-23T00:10:00-03:00"), now)).toBe(0);
});
it("quem registrou hoje vê o que falta, nunca '0 dias'", () => {
  expect(classifyPatient(p("2026-12-23T00:10:00-03:00"), now).primary?.label).toBe("Falta registrar foto, treino");
  expect(classifyPatient(p("2026-12-22T14:00:00-03:00"), now).primary?.label).toBe("Sem registro há 1 dia");
});
