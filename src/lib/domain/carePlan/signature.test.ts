import { expect, it } from "vitest";
import type { PlanContent } from "./types";
import { planSignature } from "./signature";

const a = { printed: [{ key: "treino", title: "Treino", lines: ["Treino A"], since: "2026-12-01", focus: undefined }] } as unknown as PlanContent;
it("o mesmo plano relido do banco, com as chaves em outra ordem, continua igual", () => {
  const db = { printed: [{ since: "2026-12-01", key: "treino", lines: ["Treino A"], title: "Treino" }] } as unknown as PlanContent;
  expect(planSignature(db, [{ kind: "consult", weeks: 4 }], "2026-12-24")).toBe(planSignature(a, [{ kind: "consult", weeks: 4 }], "2026-12-24"));
});
it("texto ou data diferente libera a nova versão", () => {
  const b = { printed: [{ key: "treino", title: "Treino", lines: ["Treino B"], since: "2026-12-01" }] } as unknown as PlanContent;
  expect(planSignature(b, [], "2026-12-24")).not.toBe(planSignature(a, [], "2026-12-24"));
  expect(planSignature(a, [{ kind: "consult", weeks: 4, on: "2027-01-20" }], "2026-12-24")).not.toBe(planSignature(a, [{ kind: "consult", weeks: 4 }], "2026-12-24"));
});
it("mudar a data e voltar para a sugerida não libera versão nova (D318)", () => {
  const sug = [{ kind: "consult", weeks: 4 }, { kind: "exams", weeks: 6 }] as const;
  const volta = [{ kind: "exams", weeks: 6, on: "2027-02-04" }, { kind: "consult", weeks: 4 }] as const;
  expect(planSignature(a, [...volta], "2026-12-24")).toBe(planSignature(a, [...sug], "2026-12-24"));
  expect(planSignature(a, [{ ...volta[0], on: "2027-02-05" }, volta[1]], "2026-12-24")).not.toBe(planSignature(a, [...sug], "2026-12-24"));
});
