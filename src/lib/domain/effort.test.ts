import { describe, expect, it } from "vitest";

import { effortParts, effortText, effortValue } from "./effort";

describe("esforço RIR ou PSE", () => {
  it("separa, monta e escreve", () => {
    expect(effortParts("PSE 7")).toEqual({ kind: "pse", value: "7" });
    expect(effortParts("1-2")).toEqual({ kind: "rir", value: "1-2" });
    expect(effortValue("pse", "")).toBe("PSE ");
    expect([effortText("PSE 7"), effortText("2"), effortText("PSE ")]).toEqual(["PSE 7", "RIR 2", ""]);
  });
});
