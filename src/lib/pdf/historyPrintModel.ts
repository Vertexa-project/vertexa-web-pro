// Modelo do PDF "Imprimir atendimentos": um atendimento após o outro (mais antigo primeiro, como se lê um prontuário).
import type { PrintableEncounter } from "@/lib/api/patientHistory";
import { buildPdfSections, type PdfSection } from "@/lib/clinical/pdfModel";
import { formatDateTimeBr } from "@/lib/clinical/display";

export interface HistoryPrintEntry {
  startedAt: string;
  finalizedAt: string | null;
  professional: string;
  /** "Consulta inicial · Prontuário padrão" etc. */
  model: string;
  demo: boolean;
  sections: PdfSection[];
  addenda: Array<{ author: string; date: string; text: string }>;
}
export interface HistoryPrintData {
  patientName: string;
  clinicName: string;
  periodText: string;
  emittedAt: string;
  entries: HistoryPrintEntry[];
  demoCount: number;
}

export interface EncounterMeta {
  professional: string | null;
  kindLabel: string;
  templateName: string | null;
}

export function buildHistoryPrintData(input: {
  patientName: string;
  clinicName: string;
  periodText: string;
  encounters: PrintableEncounter[];
  meta: Map<string, EncounterMeta>;
  now?: Date;
}): HistoryPrintData {
  const ordered = [...input.encounters].sort((a, b) => new Date(a.started_at).getTime() - new Date(b.started_at).getTime());
  const entries = ordered.map((e): HistoryPrintEntry => {
    const m = input.meta.get(e.id);
    return {
      startedAt: formatDateTimeBr(e.started_at),
      finalizedAt: e.finalized_at ? formatDateTimeBr(e.finalized_at) : null,
      professional: m?.professional ?? "—",
      model: [m?.kindLabel, m?.templateName].filter(Boolean).join(" · "),
      demo: e.is_demo,
      sections: buildPdfSections(e.template_snapshot.sections, e.fields),
      addenda: e.addenda.map((a) => ({ author: a.author ?? "—", date: formatDateTimeBr(a.created_at), text: a.text })),
    };
  });
  return {
    patientName: input.patientName,
    clinicName: input.clinicName,
    periodText: input.periodText,
    emittedAt: formatDateTimeBr((input.now ?? new Date()).toISOString()),
    entries,
    demoCount: entries.filter((e) => e.demo).length,
  };
}

export function historyPrintFilename(patientName: string, now: Date = new Date()): string {
  const slug =
    patientName
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .toLowerCase() || "paciente";
  return `atendimentos-${slug}-${now.toISOString().slice(0, 10)}.pdf`;
}
