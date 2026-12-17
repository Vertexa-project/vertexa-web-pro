import { useEffect } from "react";

/**
 * Carrega o gerador de PDF e as fontes quando o navegador fica ocioso, para o clique em "gerar PDF" não esperar por eles
 * (Quadro #3180, D235). Uma vez por sessão; sem efeito em teste e desligado nos testes (sem requestIdleCallback cai no setTimeout).
 */
export function usePdfWarmup(enabled = true): void {
  useEffect(() => {
    if (!enabled || typeof window === "undefined" || import.meta.env.MODE === "test") return;
    let cancelled = false;
    const run = () => {
      if (!cancelled) void import("@/lib/pdf/warmup").then((m) => m.warmPdfAssets()).catch(() => undefined);
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(run, { timeout: 4000 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(id);
      };
    }
    const t = window.setTimeout(run, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [enabled]);
}
