// Modelo do relatório de análise: junta corpo, treino, rotina e próximos passos. Puro.
import { buildBody, type BodyView } from "./body";
import { NO_RECORD } from "./delta";
import { brDate, buildNext, type NextView } from "./next";
import { buildRoutine, type RoutineView } from "./routine";
import { buildTraining, type TrainingView } from "./training";
import type { AnalysisInput } from "./types";

export interface AnalysisModel {
  patientName: string;
  firstName: string;
  clinicName: string;
  professional: AnalysisInput["professional"];
  period: AnalysisInput["period"];
  periodLabel: string;
  headline: string;
  summary: string;
  emittedAt: string;
  identity: Array<{ label: string; value: string }>;
  truncated: boolean;
  exams: Array<{ date: string; name: string }>;
  body: BodyView;
  training: TrainingView;
  routine: RoutineView;
  next: NextView;
}

const age = (birth: string | null, today: string): string => {
  if (!birth) return NO_RECORD;
  const years = Number(today.slice(0, 4)) - Number(birth.slice(0, 4)) - (today.slice(5) < birth.slice(5, 10) ? 1 : 0);
  return years >= 0 && years < 121 ? `${years} anos` : NO_RECORD;
};

function headline(input: AnalysisInput, firstName: string): string {
  const { choice, days, from } = input.period;
  if (choice === "month") {
    const month = new Date(`${from}T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", timeZone: "UTC" });
    return `${firstName}, veja como foi seu mês de ${month}`;
  }
  return choice === "custom" ? `${firstName}, veja como foram seus ${days} dias` : `${firstName}, veja como foram seus últimos ${days} dias`;
}

/** Frase de abertura só com números registrados. */
function summary(body: BodyView, training: TrainingView): string {
  const parts = [
    training.sessions.value !== NO_RECORD ? `treinos feitos: ${training.sessions.value}` : null,
    body.weight.value !== NO_RECORD ? `peso: ${body.weight.value}` : null,
    body.fat.value !== NO_RECORD ? `gordura corporal: ${body.fat.value}` : null,
  ].filter(Boolean);
  return parts.length ? `No período, ${parts.join("; ")}.` : "Ainda há poucos registros neste período.";
}

export function buildAnalysisModel(input: AnalysisInput, photoDates: { before: string | null; after: string | null }): AnalysisModel {
  const { period, patient } = input;
  const firstName = patient.name.trim().split(/\s+/)[0] || "Paciente";
  const body = buildBody(input, photoDates);
  const training = buildTraining(input);
  return {
    patientName: patient.name,
    firstName,
    clinicName: input.clinicName,
    professional: input.professional,
    period,
    periodLabel: `${brDate(period.from)} a ${brDate(period.to)}`,
    headline: headline(input, firstName),
    summary: summary(body, training),
    emittedAt: brDate(input.today),
    identity: [
      { label: "Idade", value: age(patient.birthDate, input.today) },
      { label: "Altura", value: patient.heightCm ? `${patient.heightCm} cm` : NO_RECORD },
      { label: "Objetivo", value: patient.goal || NO_RECORD },
      { label: "Período", value: `${brDate(period.from)} a ${brDate(period.to)} (${period.days} dias)` },
    ],
    truncated: input.truncated,
    exams: input.exams.filter((e) => e.date >= period.from && e.date <= period.to).sort((a, b) => b.date.localeCompare(a.date)),
    body,
    training,
    routine: buildRoutine(input),
    next: buildNext(input),
  };
}
