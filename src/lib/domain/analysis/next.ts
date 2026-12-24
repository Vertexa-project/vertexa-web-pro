// Próximos passos, pendências e metas: só o que está registrado (cronograma, pendências, metas aprovadas). Nada de texto clínico. Puro.
import { num } from "./delta";
import type { AnalysisInput } from "./types";

export const brDate = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export interface Step { title: string; detail: string }
export interface NextView {
  steps: Step[];
  pending: string[];
  goals: string[];
  schedule: Array<{ date: string; title: string; status: string }>;
  applications: Array<{ date: string; name: string; status: string }>;
  returnOn: string | null;
}

export function goalLines({ goals, patient }: AnalysisInput): string[] {
  const g = goals;
  return [
    g.strengthPerWeek ? `Treino de força: ${g.strengthPerWeek} ${g.strengthPerWeek === 1 ? "vez" : "vezes"} por semana` : null,
    g.cardioMinPerWeek ? `Cardio: ${g.cardioMinPerWeek} min por semana` : null,
    g.mobilityPerWeek ? `Mobilidade: ${g.mobilityPerWeek} ${g.mobilityPerWeek === 1 ? "vez" : "vezes"} por semana` : null,
    patient.targetWeight ? `Meta de peso: ${num(patient.targetWeight)} kg` : null,
  ].filter((x): x is string => x != null);
}

/** Etapas iguais (mesmo nome, dia e situação) aparecem uma vez: cada consulta fechada grava o seu retorno. */
function unique<T>(list: readonly T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return list.filter((x) => !seen.has(key(x)) && !!seen.add(key(x)));
}

export function buildNext(input: AnalysisInput): NextView {
  const { today } = input;
  const exams = [...new Set(input.pendingExams.map((e) => e.trim()))]; // o mesmo exame em dois pedidos aparece uma vez
  const milestones = unique(input.milestones, (m) => `${m.title}|${m.dueOn}|${m.status}`);
  const planned = milestones.filter((m) => m.status === "planned").sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const late = planned.filter((m) => m.dueOn < today);
  const upcoming = planned.filter((m) => m.dueOn >= today);
  const lateApps = input.applications.filter((a) => a.status === "planned" && a.scheduledOn < today);
  const goals = goalLines(input);

  const steps: Step[] = [
    ...late.map((m) => ({ title: m.title, detail: `pendente desde ${brDate(m.dueOn)}` })),
    ...unique(upcoming, (m) => m.title).map((m) => ({ title: m.title, detail: `até ${brDate(m.dueOn)}` })),
    ...(exams.length ? [{ title: "Enviar exames pedidos", detail: exams.slice(0, 3).join(", ") }] : []),
    ...goals.map((g) => ({ title: g.split(":")[0]!, detail: g.split(": ")[1]! })),
  ].slice(0, 3);

  const returns = [
    ...upcoming.filter((m) => m.kind === "consult").map((m) => m.dueOn),
    ...input.appointments.filter((a) => a.day >= today).map((a) => a.day),
  ].sort();

  const STATUS: Record<string, string> = { planned: "previsto", done: "feito", skipped: "pulado", cancelled: "cancelado" };
  return {
    steps,
    pending: [
      ...late.map((m) => `${m.title} (era para ${brDate(m.dueOn)})`),
      ...exams.map((e) => `Exame pedido: ${e}`),
      ...lateApps.map((a) => `Aplicação: ${a.name} (era para ${brDate(a.scheduledOn)})`),
    ],
    goals,
    schedule: milestones.filter((m) => m.status !== "cancelled").sort((a, b) => a.dueOn.localeCompare(b.dueOn))
      .map((m) => ({ date: brDate(m.dueOn), title: m.title, status: m.status === "planned" && m.dueOn < today ? "atrasado" : STATUS[m.status] ?? m.status })),
    applications: input.applications
      .filter((a) => (a.status === "done" || a.status === "planned"))
      .filter((a) => (a.doneOn ?? a.scheduledOn) >= input.period.from)
      .sort((a, b) => (a.doneOn ?? a.scheduledOn).localeCompare(b.doneOn ?? b.scheduledOn))
      .map((a) => ({ date: brDate(a.doneOn ?? a.scheduledOn), name: a.name, status: a.status === "done" ? "feita" : "prevista" })),
    returnOn: returns[0] ?? null,
  };
}
