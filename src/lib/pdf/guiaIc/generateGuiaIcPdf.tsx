// Gera (no navegador) o PDF do guia de IC com a marca da clínica (Quadro #3183). As ilustrações vêm de /biblioteca/ic/ (arquivos da biblioteca, sem dado de paciente).
import { pdf } from "@react-pdf/renderer";

import type { Biblioteca, GuiaDoc } from "../../../../supabase/functions/_shared/guiaIc/types";
import { guiaIlustracaoUrl } from "@/lib/domain/guiaIc";
import { getBookletProfile } from "@/lib/api/clinicLibrary";
import { cachedBrand, loadContext } from "../generatePlanPdf";
import { registerReportFonts } from "../fonts";
import { GuiaIcPdf } from "./GuiaIcPdf";

export interface GuiaIcPdfInput {
  doc: GuiaDoc;
  lib: Biblioteca;
  docId: string;
  version: number;
  now?: Date;
}

export async function buildGuiaIcPdf(i: GuiaIcPdfInput): Promise<Blob> {
  registerReportFonts();
  const [ctx, profile] = await Promise.all([
    loadContext({ patientName: "", professionalName: i.doc.profissional_nome || null, now: i.now }),
    cachedBrand().then((b) => (b?.clinicId ? getBookletProfile(b.clinicId) : null)),
  ]);
  const d = i.now ?? new Date();
  const emittedAt = d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return pdf(
    <GuiaIcPdf
      doc={i.doc}
      lib={i.lib}
      clinicName={ctx.clinicName}
      profile={profile}
      logoUri={ctx.brand.logoUri}
      color={ctx.brand.color}
      illustrationSrc={(id) => guiaIlustracaoUrl(i.lib, id)}
      emittedAt={emittedAt}
      codeSeed={`guia-ic|${i.docId}|${i.version}`}
    />,
  ).toBlob();
}
