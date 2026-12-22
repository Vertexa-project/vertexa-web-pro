import { describe, expect, it } from "vitest";

import { orderItems, recentWarnings, type PastOrder } from "./examHistory";

const order = (date: string, over: Partial<PastOrder> = {}): PastOrder => ({
  id: date, date, title: "Pedido", received: [], blocks: [
    { templateId: "t1", title: "MAPA de 24 horas", requests: "MAPA." },
    { templateId: null, title: "Exames laboratoriais", requests: "TSH; T4 livre" },
    { templateId: null, title: "Tomografia de tórax", requests: "Tomografia de tórax" },
  ], ...over,
});
const NOW = new Date("2026-12-22T12:00:00-03:00");

describe("pedidos anteriores", () => {
  it("repetir marca os mesmos exames, sem justificativa nenhuma", () => {
    expect(orderItems(order("2026-12-01T10:00:00Z"))).toEqual([
      { kind: "modelo", template_id: "t1" }, { kind: "lab", name: "TSH" }, { kind: "lab", name: "T4 livre" }, { kind: "avulso", name: "Tomografia de tórax" },
    ]);
  });
  it("avisa com a data o que foi pedido ou teve resultado em 90 dias; o antigo não avisa", () => {
    const w = recentWarnings(["tsh", "MAPA de 24 horas", "Ferritina"], [order("2026-12-01T10:00:00Z")], [{ name: "Ferritina", date: "2026-11-10" }], NOW);
    expect(w).toEqual(["tsh: pedido em 01/12/2026.", "MAPA de 24 horas: pedido em 01/12/2026.", "Ferritina: com resultado em 10/11/2026."]);
    expect(recentWarnings(["TSH"], [order("2026-05-01T10:00:00Z")], [], NOW)).toEqual([]);
  });
});
