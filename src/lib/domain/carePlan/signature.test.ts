import { expect, it } from "vitest";
import type { PlanContent } from "./types";
import { planSignature } from "./signature";

const a = { printed: [{ key: "treino", title: "Treino", lines: ["Treino A"], since: "2026-12-01", focus: undefined }] } as unknown as PlanContent;
it("o mesmo plano relido do banco, com as chaves em outra ordem, continua igual", () => {
  const db = { printed: [{ since: "2026-12-01", key: "treino", lines: ["Treino A"], title: "Treino" }] } as unknown as PlanContent;
  expect(planSignature(db, [{ kind: "consult", weeks: 4 }])).toBe(planSignature(a, [{ kind: "consult", weeks: 4 }]));
});
it("texto ou data diferente libera a nova versão", () => {
  const b = { printed: [{ key: "treino", title: "Treino", lines: ["Treino B"], since: "2026-12-01" }] } as unknown as PlanContent;
  expect(planSignature(b, [])).not.toBe(planSignature(a, []));
  expect(planSignature(a, [{ kind: "consult", weeks: 4, on: "2027-01-20" }])).not.toBe(planSignature(a, [{ kind: "consult", weeks: 4 }]));
});
