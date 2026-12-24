// Prévia do PDF como o paciente vai receber: refeita pouco depois de cada mudança.
import { useEffect, useRef, useState } from "react";

import { PdfPagesPreview } from "@/components/patient/docimport/PdfPagesPreview";
import { Skeleton } from "@/components/ui/skeleton";
import { loadPlanPdf } from "@/hooks/usePlanEditor";
import type { PrintedSection } from "@/lib/domain/carePlan/types";
import type { ReportMilestone } from "@/lib/domain/returnReport";
import { captureException } from "@/lib/observability/sentry";

interface Props { patientName: string; professionalName: string | null; registry: string | null; sections: PrintedSection[]; milestones: ReportMilestone[] }

export function PlanPreview({ patientName, professionalName, registry, sections, milestones }: Props) {
  const [bytes, setBytes] = useState<ArrayBuffer | null>(null);
  const [failed, setFailed] = useState(false);
  const first = useRef(true);
  const key = JSON.stringify([patientName, professionalName, registry, sections, milestones]);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const { buildCarePlanPdf } = await loadPlanPdf();
        const blob = await buildCarePlanPdf({ patientName, professionalName, professionalRegistry: registry, sections, milestones });
        const next = await blob.arrayBuffer();
        if (alive) { first.current = false; setBytes(next); setFailed(false); }
      } catch (e) {
        captureException(e, { source: "care-plan", scope: "preview" });
        if (alive) setFailed(true);
      }
    }, first.current ? 0 : 800); // a primeira não espera; depois, só quando a pessoa para de escrever
    return () => { alive = false; clearTimeout(t); };
    // a chave resume as entradas: os vetores mudam de identidade a cada desenho
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (failed) return <p role="alert" className="text-sm text-destructive">Não foi possível montar a prévia do PDF.</p>;
  if (!bytes) return <Skeleton className="h-64 w-full" />;
  return (
    <div className="relative max-h-[70vh] overflow-y-auto overflow-x-hidden rounded-md border bg-muted/30" aria-label="Prévia do PDF">
      <PdfPagesPreview bytes={bytes} maxPages={30} label="Plano" className="max-h-none" />
    </div>
  );
}
