import { describe, expect, it } from "vitest";
import { formatDateBr, formatDateTimeBr } from "./display";

describe("datas do atendimento em Brasília", () => {
  it("2024-05-11T15:00:00Z é 12:00 em Brasília, em qualquer fuso do aparelho", () => {
    expect(formatDateTimeBr("2024-05-11T15:00:00Z")).toBe("11/05/2024 às 12:00");
    expect(formatDateTimeBr("2024-05-11T02:30:00Z")).toBe("10/05/2024 às 23:30");
    expect(formatDateTimeBr("2024-05-11T12:00:00-03:00")).toBe("11/05/2024 às 12:00");
  });
  it("data sem hora não muda de dia", () => {
    expect(formatDateBr("2024-05-11")).toBe("11/05/2024");
    expect(formatDateBr("2024-05-11T02:30:00Z")).toBe("10/05/2024");
  });
});
