import { getPatientAdherence } from "@/lib/api/adherenceAreas";
import { windowStart } from "@/lib/domain/reportPeriod";

const brDay = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

/** Adesão ao plano dos últimos `days` dias: a mesma consulta para o cartão da ficha e para quem a adianta. */
export function patientAdherenceQuery(patientId: string, days: number) {
  const now = new Date();
  const to = brDay(now);
  const from = brDay(windowStart(now, days));
  return { queryKey: ["patient-adherence", patientId, from, to], queryFn: () => getPatientAdherence(patientId, from, to) };
}
