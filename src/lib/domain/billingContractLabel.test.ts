import { describe, expect, it } from "vitest";
import { contractStatusLabel } from "./billingHub";

describe("contractStatusLabel", () => {
  it("traduz o status do contrato", () => {
    expect(contractStatusLabel("active")).toBe("ativo");
    expect(contractStatusLabel("pending")).toBe("aguardando início");
    expect(contractStatusLabel("ended")).toBe("encerrado");
    expect(contractStatusLabel("cancelled")).toBe("cancelado");
    expect(contractStatusLabel(null)).toBe("—");
  });
});
