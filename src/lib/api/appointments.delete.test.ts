import { expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rows: [] as { id: string }[] }));
vi.mock("@/lib/supabase", () => ({ supabase: { from: () => ({ delete: () => ({ eq: () => ({ select: async () => ({ data: h.rows, error: null }) }) }) }) } }));
import { DELETE_DENIED, deleteAppointment } from "./appointments";

it("excluir sem permissão avisa em vez de fingir que apagou (D328)", async () => {
  await expect(deleteAppointment("a1")).rejects.toThrow(DELETE_DENIED);
  h.rows = [{ id: "a1" }];
  await expect(deleteAppointment("a1")).resolves.toBeUndefined();
});
