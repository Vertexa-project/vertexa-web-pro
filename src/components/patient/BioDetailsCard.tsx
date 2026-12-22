// Antropometria — o que a bioimpedância traz além de peso e % de gordura (Quadro #3428): altura, IMC do laudo, massas e segmentos.
import { useState } from "react";

import { NativeSelect } from "@/components/fin/FinUi";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { bioDetails, hasBioDetails } from "@/lib/domain/bioDetails";
import { formatDate } from "@/lib/domain/format";
import type { BodyAssessment } from "@/types/db";

export function BioDetailsCard({ assessments }: { assessments: BodyAssessment[] }) {
  const list = assessments.filter(hasBioDetails).sort((a, b) => String(b.assessed_at ?? "").localeCompare(String(a.assessed_at ?? "")));
  const [picked, setPicked] = useState("");
  const current = list.find((a) => a.id === picked) ?? list[0];
  if (!current) return null;
  const d = bioDetails(current);
  const when = (a: BodyAssessment) => (a.assessed_at ? formatDate(a.assessed_at) : "sem data");
  return (
    <Card data-testid="bio-detalhes">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle>Bioimpedância</CardTitle>
        {list.length > 1 ? (
          <NativeSelect aria-label="Data da bioimpedância" className="w-40" value={current.id} onChange={(e) => setPicked(e.target.value)}>
            {list.map((a) => <option key={a.id} value={a.id}>{when(a)}</option>)}
          </NativeSelect>
        ) : (
          <span className="text-sm text-muted-foreground">{when(current)}</span>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {d.values.map((v) => (
            <div key={v.label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{v.label}</dt>
              <dd className="break-words text-lg font-semibold text-foreground">{v.value}</dd>
            </div>
          ))}
        </dl>
        {d.imcNote ? <p role="status" className="rounded-md border border-warning/40 bg-warning/15 px-3 py-2 text-sm text-warning-foreground dark:text-warning">{d.imcNote}</p> : null}
        {d.segments.length ? (
          <table className="w-full text-sm">
            <caption className="sr-only">Segmentos da bioimpedância</caption>
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 pr-2 font-medium">Segmento</th>
                <th className="py-2 pr-2 text-right font-medium">Massa magra</th>
                <th className="py-2 text-right font-medium">Gordura</th>
              </tr>
            </thead>
            <tbody>
              {d.segments.map((s) => (
                <tr key={s.label} className="border-b last:border-0">
                  <td className="py-2 pr-2">{s.label}</td>
                  <td className="py-2 pr-2 text-right">{s.lean}</td>
                  <td className="py-2 text-right">{s.fat}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </CardContent>
    </Card>
  );
}
