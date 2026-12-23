import { beforeEach, describe, expect, it, vi } from "vitest";

/** D270: a tela precisa saber antes se a regra chat_messages_insert aceita o envio. */
const state = vi.hoisted(() => ({ participants: [] as unknown[], error: null as unknown }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: vi.fn().mockResolvedValue({ data: "ch-1", error: null }),
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        order: () => Promise.resolve({ data: [], error: null }),
        limit: () => Promise.resolve(table === "chat_participants" ? { data: state.participants, error: state.error } : { data: [], error: null }),
      };
      return q;
    },
  },
}));

const { getChatThread } = await import("./chat");

describe("getChatThread · canWrite", () => {
  beforeEach(() => {
    state.participants = [];
    state.error = null;
  });
  it("fora da conversa = só leitura", async () => {
    expect((await getChatThread("p", "me")).canWrite).toBe(false);
  });
  it("participante pode escrever", async () => {
    state.participants = [{ profile_id: "me" }];
    expect((await getChatThread("p", "me")).canWrite).toBe(true);
  });
  it("checagem que falha não trava o campo (o envio avisa)", async () => {
    state.error = { message: "x" };
    expect((await getChatThread("p", "me")).canWrite).toBe(true);
  });
});
