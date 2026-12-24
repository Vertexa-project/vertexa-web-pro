/** Gera no navegador o PDF de uma página do card de pontos (os dados já vêm prontos do servidor) e baixa. */
import { pdf } from "@react-pdf/renderer";

import { PointsReportDoc, type PointsReportData } from "./PointsReport";
import { registerReportFonts } from "./fonts";
import { loadReportBrand } from "./reportBrand";
import { formatDate } from "@/lib/domain/format";
import type { WeekPoints } from "@/lib/domain/weekPoints";

export interface PointsReportInput {
  patientName: string;
  goal: string | null;
  clinicName: string | null;
  points: WeekPoints;
  /** "Agora" injetável (testes). Default: new Date(). */
  now?: Date;
}

function slugify(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .toLowerCase() || "paciente"
  );
}

export function pointsReportFilename(patientName: string, now: Date): string {
  const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return `pontos-${slugify(patientName)}-${ymd}.pdf`;
}

export function buildPointsReportData(input: PointsReportInput): PointsReportData {
  return {
    patientName: input.patientName,
    goal: input.goal,
    clinicName: input.clinicName?.trim() || "Clínica",
    emittedAt: formatDate(input.now ?? new Date()),
    points: input.points,
  };
}

/** Gera o Blob do PDF a partir do modelo já montado. */
export async function generatePointsReportBlob(data: PointsReportData): Promise<Blob> {
  registerReportFonts();
  const brand = data.brand !== undefined ? data.brand : await loadReportBrand();
  return pdf(<PointsReportDoc data={{ ...data, brand }} />).toBlob();
}

export async function downloadPointsReport(input: PointsReportInput): Promise<void> {
  const now = input.now ?? new Date();
  const data = buildPointsReportData({ ...input, now });
  const blob = await generatePointsReportBlob(data);
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = pointsReportFilename(data.patientName, now);
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
