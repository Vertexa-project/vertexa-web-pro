// Relatório da simulação da migração das dietas bloqueadas (Quadro #3181). Puro; o script lê o banco/arquivo e imprime.
import { planMigration, type MealChange, type MigMeal, type PlanStatus } from "./blockedPlans";

export interface PlanRow {
  id: string;
  patient_id: string | null;
  title: string;
  status: string;
  created_at: string;
  meals: MigMeal[];
}

export interface PlanReport {
  plan_id: string;
  patient_id: string | null;
  title: string;
  status: string;
  is_latest: boolean;
  resultado: PlanStatus;
  avisos_antes: string[];
  avisos_depois: string[];
  refeicoes_alteradas: MealChange[];
  refeicoes_nao_convertidas: Array<{ mealId: string; name: string | null; reason: string }>;
}

export interface Report {
  modo: "simulacao" | "escrita";
  gerado_em: string;
  fonte: string;
  totais: { planos: number; bloqueados: number; convertiveis: number; revisar: number; refeicoes_a_alterar: number };
  planos: PlanReport[];
}

function latestPerPatient(rows: PlanRow[]): Set<string> {
  const best = new Map<string, PlanRow>();
  for (const r of rows) {
    const k = r.patient_id ?? r.id;
    const cur = best.get(k);
    if (!cur || r.created_at > cur.created_at) best.set(k, r);
  }
  return new Set([...best.values()].map((r) => r.id));
}

export function buildReport(rows: PlanRow[], fonte: string, soAtivo: boolean): Report {
  const latest = latestPerPatient(rows);
  const planos: PlanReport[] = [];
  for (const r of rows) {
    if (soAtivo && !latest.has(r.id)) continue;
    const m = planMigration(r.meals ?? []);
    planos.push({
      plan_id: r.id,
      patient_id: r.patient_id,
      title: r.title,
      status: r.status,
      is_latest: latest.has(r.id),
      resultado: m.status,
      avisos_antes: m.issuesBefore,
      avisos_depois: m.issuesAfter,
      refeicoes_alteradas: m.changes,
      refeicoes_nao_convertidas: m.skipped,
    });
  }
  return {
    modo: "simulacao",
    gerado_em: new Date().toISOString(),
    fonte,
    totais: {
      planos: planos.length,
      bloqueados: planos.filter((p) => p.resultado !== "ok").length,
      convertiveis: planos.filter((p) => p.resultado === "convertivel").length,
      revisar: planos.filter((p) => p.resultado === "revisar").length,
      refeicoes_a_alterar: planos.reduce((a, p) => a + p.refeicoes_alteradas.length, 0),
    },
    planos,
  };
}

