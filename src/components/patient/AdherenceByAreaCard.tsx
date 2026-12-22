import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getPatientAdherence } from "@/lib/api/adherenceAreas";
import { adherenceDetail, adherenceValue, AREA_LABEL } from "@/lib/domain/adherenceAreas";
import { windowStart } from "@/lib/domain/reportPeriod";

const PERIODS = [7, 14, 28, 90] as const;
const brDay = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

/** Adesão ao plano por área (feito ÷ previsto). 7/14/28 como na tela Atividades do app; 90 é o período padrão dos PDFs. */
export function AdherenceByAreaCard({ patientId }: { patientId: string }) {
  const [days, setDays] = useState<(typeof PERIODS)[number]>(7);
  const now = Date.now();
  const to = brDay(new Date(now));
  const from = brDay(windowStart(new Date(now), days));
  const q = useQuery({ queryKey: ["patient-adherence", patientId, from, to], queryFn: () => getPatientAdherence(patientId, from, to) });
  return (
    <Card data-testid="adherence-areas">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-base">Adesão ao plano</CardTitle>
        <div role="group" aria-label="Período da adesão" className="flex gap-1">
          {PERIODS.map((p) => (
            <Button key={p} type="button" size="sm" variant={p === days ? "default" : "outline"} aria-pressed={p === days} onClick={() => setDays(p)}>{p} dias</Button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        {q.isLoading ? <Skeleton className="h-16 w-full" /> : q.isError ? (
          <p className="text-sm text-destructive">Não foi possível carregar a adesão.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {(q.data ?? []).map((r) => (
              <li key={r.area} data-testid={`adherence-${r.area}`} className="min-w-0 rounded-lg border p-3">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">{AREA_LABEL[r.area]}</p>
                <p className="mt-1 text-lg font-semibold text-foreground">{adherenceValue(r)}</p>
                <p className="text-xs text-muted-foreground">{adherenceDetail(r)}</p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
