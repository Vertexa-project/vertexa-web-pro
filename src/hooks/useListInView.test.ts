import { describe, expect, it } from "vitest";

import { listScrollDelta } from "./useListInView";

describe("listScrollDelta", () => {
  const area = { top: 150, bottom: 660 };
  it("não rola quando a lista já cabe", () => expect(listScrollDelta({ bottom: 600 }, { top: 300 }, area)).toBe(0));
  it("rola só o que falta para a lista aparecer", () => expect(listScrollDelta({ bottom: 900 }, { top: 610 }, area)).toBe(248));
  it("nunca esconde o campo para mostrar a lista", () => expect(listScrollDelta({ bottom: 900 }, { top: 300 }, area)).toBe(142));
  it("campo já no topo não rola", () => expect(listScrollDelta({ bottom: 900 }, { top: 150 }, area)).toBe(0));
});
