import { act, renderHook, waitFor } from "@testing-library/react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

/** D274 (Quadro #2660): sem rede a mensagem ficava em espera, sem aviso, e saía sozinha quando a rede voltava. */
const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/chat", async (orig) => ({ ...(await orig<typeof import("@/lib/api/chat")>()), sendChatMessage: send }));
const { useSendChatMessage } = await import("./useChat");

afterEach(() => onlineManager.setOnline(true));

it("sem rede falha na hora e não reenvia quando a rede volta", async () => {
  send.mockRejectedValue(new TypeError("Failed to fetch"));
  const client = new QueryClient();
  const onSent = vi.fn();
  const { result } = renderHook(() => useSendChatMessage("p1", onSent), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  onlineManager.setOnline(false);
  act(() => result.current.mutate({ channelId: "c", senderProfileId: "me", body: "oi" } as never));
  await waitFor(() => expect(result.current.isError).toBe(true));
  act(() => onlineManager.setOnline(true));
  await new Promise((r) => setTimeout(r, 50));
  expect(send).toHaveBeenCalledTimes(1);
  expect(onSent).not.toHaveBeenCalled();
});
