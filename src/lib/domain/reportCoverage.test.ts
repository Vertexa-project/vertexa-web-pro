import { describe, expect, it } from "vitest";

import { lowCoverageNotice } from "./reportCoverage";

describe("lowCoverageNotice", () => {
  it("abaixo de 50% avisa com o texto combinado", () => {
    expect(lowCoverageNotice(10, 30)).toBe("Poucos registros (10 de 30 dias): a média pode não representar o período");
    expect(lowCoverageNotice(14, 30)).not.toBeNull();
  });
  it("50% ou mais não avisa", () => {
    expect(lowCoverageNotice(15, 30)).toBeNull();
    expect(lowCoverageNotice(30, 30)).toBeNull();
  });
  it("sem registro ou sem período conhecido não vira aviso nem zero", () => {
    expect(lowCoverageNotice(0, 30)).toBeNull();
    expect(lowCoverageNotice(3, 0)).toBeNull();
  });
});
