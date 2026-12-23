import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ series: vi.fn() }));
vi.mock("@/lib/api/weight", () => ({ getWeightSeries: h.series, getPendingWeights: vi.fn(), reviewWeightLog: vi.fn() }));

import { useLatestWeight } from "./useBodyAssessments";

it("o peso do cadastro não aparece enquanto as pesagens carregam (D287)", async () => {
  let done: (v: unknown) => void = () => undefined;
  h.series.mockReturnValue(new Promise((r) => { done = r; }));
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useLatestWeight({ id: "p1", start_weight: 78.4, current_weight: 78.4 }), { wrapper });
  expect(result.current).toMatchObject({ current: null, start: null, delta: null, isLoading: true });
  done([{ date: "2026-12-08T12:00:00Z", weight: 68, source: "app", method: null }]);
  await waitFor(() => expect(result.current).toMatchObject({ current: 68, isLoading: false }));
});

it("sem nenhuma pesagem, continua valendo o peso do cadastro", async () => {
  h.series.mockResolvedValue([]);
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useLatestWeight({ id: "p2", start_weight: 78.4 }), { wrapper });
  await waitFor(() => expect(result.current).toMatchObject({ current: 78.4, isLoading: false }));
});
