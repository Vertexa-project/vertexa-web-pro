import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const structure = vi.hoisted(() => vi.fn());
const box = vi.hoisted(() => ({ onChunk: null as null | ((c: unknown) => void) }));

vi.mock("@/lib/api/clinical", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  structureEncounter: structure,
  setEncounterStatus: vi.fn(async () => undefined),
  uploadAudioChunk: vi.fn(async () => undefined),
  registerChunk: vi.fn(async () => "chunk-1"),
  transcribeChunk: vi.fn(async () => undefined),
}));
vi.mock("@/lib/clinical/audioRecorder", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  ChunkedRecorder: class {
    constructor(_ms: number, o: { onChunk: (c: unknown) => void }) { box.onChunk = o.onChunk; }
    async start() {}
    stop() { box.onChunk?.({ seq: 0, blob: new Blob(["a"]), ext: "webm", uploadMime: "audio/webm", durationMs: 1000 }); }
    pause() {}
    resume() {}
    elapsedMs() { return 0; }
  },
}));

import { useEncounterRecording } from "./useEncounterRecording";

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const enc = { id: "e1", clinic_id: "c1", status: "rascunho" };

async function recordAndFinish() {
  const args = [enc, []] as unknown as Parameters<typeof useEncounterRecording>;
  const h = renderHook(() => useEncounterRecording(...args), { wrapper });
  await act(async () => { await h.result.current.start(); });
  await act(async () => { await h.result.current.finish(); });
  await waitFor(() => expect(h.result.current.working).toBeNull());
}

describe("encerrar a gravação", () => {
  beforeEach(() => structure.mockReset());
  it("organiza o prontuário uma vez só", async () => {
    structure.mockImplementation(() => new Promise((r) => setTimeout(r, 30)));
    await recordAndFinish();
    expect(structure).toHaveBeenCalledTimes(1);
  });
  it("se a organização falhou, tenta de novo", async () => {
    structure.mockImplementationOnce(() => new Promise((_, no) => setTimeout(() => no(new Error("rede")), 30))).mockResolvedValue({});
    await recordAndFinish();
    expect(structure).toHaveBeenCalledTimes(2);
  });
});
