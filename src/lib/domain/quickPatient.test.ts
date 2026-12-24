import { describe, expect, it } from "vitest";
import { phoneText } from "./quickPatient";

describe("telefone como se lê", () => {
  it("põe a máscara no que veio só com números e não mexe no que não é do Brasil", () => {
    expect(phoneText("92900011234")).toBe("(92) 90001-1234");
    expect(phoneText("+55 92 3000-1234")).toBe("(92) 3000-1234");
    expect(phoneText("+351 912 345 678 90")).toBe("+351 912 345 678 90");
    expect(phoneText(null)).toBe("");
  });
});
