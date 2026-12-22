// Quadro #3428, D268: rótulos de data da curva de peso não podem se sobrepor (09/10 e 11/10).
import { describe, expect, it } from "vitest";
import { isValidElement, type ReactNode } from "react";

import { WeightCurve } from "./charts";

type P = { x?: number; y?: number; children?: ReactNode };
function all(node: ReactNode): P[] {
  if (Array.isArray(node)) return node.flatMap(all);
  if (!isValidElement(node)) return [];
  const p = node.props as P;
  return [p, ...all(p.children)];
}
const labels = (dates: string[]) =>
  all(WeightCurve({ points: dates.map((date, i) => ({ date, weight: 70 - i * 0.1, source: "app" })), width: 515, height: 100 }))
    .filter((p) => p.y === 94 && typeof p.children === "string")
    .map((p) => ({ x: p.x!, t: p.children as string }));

describe("eixo de datas da curva de peso", () => {
  it("pula o rótulo que encosta no anterior, mantendo o primeiro e o último", () => {
    const l = labels(["2026-10-09", "2026-10-11", "2026-11-20", "2026-12-18"]);
    expect(l.map((x) => x.t)).toEqual(["09/10", "20/11", "18/12"]);
  });
  it("rótulo colado no último dá lugar ao último", () => {
    expect(labels(["2026-10-01", "2026-11-01", "2026-12-16", "2026-12-18"]).map((x) => x.t)).toEqual(["01/10", "01/11", "18/12"]);
  });
  it("datas espaçadas ficam todas", () => {
    expect(labels(["2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"])).toHaveLength(4);
  });
});
