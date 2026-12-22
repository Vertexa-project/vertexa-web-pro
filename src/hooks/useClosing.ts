// Estado do fechamento com gravação automática em fila (uma de cada vez, na ordem em que a pessoa digitou).
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { clinicalErrorMessage } from "@/lib/api/clinical";
import { getClosing, saveClosing } from "@/lib/api/closing";
import type { ClosingData } from "@/lib/domain/closing";

export type SaveState = "idle" | "saving" | "saved" | "error";

export function useClosing(encounterId: string, enabled: boolean) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["clinical", "closing", encounterId], queryFn: () => getClosing(encounterId), enabled: enabled && Boolean(encounterId), retry: false });
  const [local, setLocal] = useState<{ id: string; data: ClosingData } | null>(null);
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<{ id: string; data: ClosingData } | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<number | undefined>(undefined);

  /** Grava o que falta e espera; quem finaliza chama antes. */
  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const job = pending.current;
    if (!job) { await chain.current; return; }
    pending.current = null;
    setState("saving");
    const run = chain.current.then(() => saveClosing(job.id, job.data));
    chain.current = run.catch(() => undefined);
    try {
      await run;
      qc.setQueryData(["clinical", "closing", job.id], job.data);
      setState("saved");
      setError(null);
    } catch (e) {
      pending.current ??= job;
      setState("error");
      setError(clinicalErrorMessage(e));
      throw e;
    }
  }, [qc]);

  useEffect(() => () => { void flush().catch(() => undefined); }, [encounterId, flush]);

  const data = local?.id === encounterId ? local.data : q.data ?? null;
  const update = useCallback((next: ClosingData) => {
    setLocal({ id: encounterId, data: next });
    pending.current = { id: encounterId, data: next };
    setState("idle");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush().catch(() => undefined), 700);
  }, [encounterId, flush]);

  return { data, update, flush, state, error, isLoading: enabled && q.isLoading, isError: q.isError, refetch: q.refetch };
}
