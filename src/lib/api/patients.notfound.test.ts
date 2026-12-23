import { describe, expect, it, vi } from "vitest";

/** D270: ficha fora do alcance não pode virar 406 no navegador (.single com 0 linhas). */
const single = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ single, maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }) },
}));

const { getPatient } = await import("./patients");

describe("getPatient fora do alcance", () => {
  it("usa maybeSingle e mantém o código de 0 linhas", async () => {
    await expect(getPatient("x")).rejects.toMatchObject({ code: "PGRST116" });
    expect(single).not.toHaveBeenCalled();
  });
});
