// Migra as dietas BLOQUEADAS por importação ambígua (Quadro #3181, item 5).
//
// COMO O BLOQUEIO É MARCADO (código do #2114/#2663/#2680): não há coluna de bloqueio. A aba Plano alimentar calcula
// planStructureIssues(meals) (src/lib/domain/planEnergy.ts): refeição cujos itens trazem "Opção 2" como se fosse alimento,
// ou refeição sem alimentos. Com algum aviso, o botão "Enviar ao paciente" fica desabilitado.
// CONSERTO: cada "Opção N" colada vira uma alternativa de verdade em meals.options (src/lib/domain/mealShare/blockedPlans.ts).
//
// SIMULAÇÃO é o padrão: só lê e imprime um relatório JSON do que mudaria. NÃO escreve nada.
// Escrita só com --apply, e exige --backup <arquivo.json> (cópia do antes de cada refeição) e CONFIRMO_C3181=sim.
//
// Uso (a partir da raiz do repositório):
//   Simulação offline, sem banco:  npx vite-node scripts/c3181/migrar-dietas-bloqueadas.ts --input dump.json --out relatorio.json
//     dump.json = [{ "id": "plano", "patient_id": "...", "title": "...", "status": "active", "created_at": "...", "meals": [ {id,time,name,items,calories,order_index,options} ] }]
//   Simulação lendo o banco:       SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx vite-node scripts/c3181/migrar-dietas-bloqueadas.ts --out relatorio.json
//   Escrita (só com decisão):      CONFIRMO_C3181=sim ... npx vite-node scripts/c3181/migrar-dietas-bloqueadas.ts --apply --backup antes.json
// Opções: --so-ativo (só o plano mais recente de cada paciente), --clinica <uuid> (só os pacientes da clínica).
// O relatório não leva nome de paciente, só ids.
import fs from "node:fs";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { buildReport } from "../../src/lib/domain/mealShare/blockedReport";
import type { PlanRow } from "../../src/lib/domain/mealShare/blockedReport";

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const flag = (name: string): boolean => process.argv.includes(name);

async function main(): Promise<void> {
  const input = arg("--input");
  const out = arg("--out");
  const apply = flag("--apply");
  // Trava de escrita ANTES de qualquer acesso ao banco.
  if (apply && process.env.CONFIRMO_C3181 !== "sim") throw new Error("Escrita recusada: defina CONFIRMO_C3181=sim depois de conferir o relatório da simulação.");
  if (apply && !arg("--backup")) throw new Error("Escrita exige --backup <arquivo.json>.");
  let rows: PlanRow[];
  let fonte: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: SupabaseClient<any, "public", any> | null = null;

  if (input) {
    rows = JSON.parse(fs.readFileSync(input, "utf8")) as PlanRow[];
    fonte = `arquivo ${input}`;
    if (apply) throw new Error("--apply não vale com --input (arquivo). Escrita só direto no banco.");
  } else {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("Informe --input <dump.json> ou SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (só leitura na simulação).");
    db = createClient(url, key, { auth: { persistSession: false } });
    const clinica = arg("--clinica");
    let q = db.from("nutrition_plans").select("id, patient_id, title, status, created_at, meals ( id, time, name, items, calories, order_index, options )").order("created_at", { ascending: false });
    if (clinica) {
      const { data: pts, error: ep } = await db.from("patients").select("id").eq("clinic_id", clinica);
      if (ep) throw ep;
      q = q.in("patient_id", ((pts ?? []) as Array<{ id: string }>).map((x) => x.id));
    }
    const { data, error } = await q;
    if (error) throw error;
    rows = (data ?? []) as unknown as PlanRow[];
    fonte = `banco ${new URL(url).host}`;
  }

  const report = buildReport(rows, fonte, flag("--so-ativo"));

  if (apply) {
    const backup = arg("--backup") as string;
    if (!db) throw new Error("Escrita só direto no banco.");
    const todas = report.planos.filter((p) => p.resultado !== "ok").flatMap((p) => p.refeicoes_alteradas.map((c) => ({ plano: p.plan_id, ...c })));
    fs.writeFileSync(backup, JSON.stringify({ gerado_em: report.gerado_em, antes: todas.map((c) => ({ meal_id: c.mealId, plano: c.plano, ...c.before })) }, null, 2));
    report.modo = "escrita";
    let feitas = 0;
    for (const c of todas) {
      // relê a refeição: se mudou desde a simulação, não mexe
      const { data: cur, error: e1 } = await db.from("meals").select("items, options").eq("id", c.mealId).single();
      if (e1) throw e1;
      if (JSON.stringify((cur as { items: string[] | null }).items ?? []) !== JSON.stringify(c.before.items)) {
        console.error(`pulada ${c.mealId}: itens mudaram depois da simulação`);
        continue;
      }
      const { error } = await db.from("meals").update({ items: c.after.items, options: c.after.options }).eq("id", c.mealId);
      if (error) throw error;
      feitas += 1;
    }
    console.error(`escrita: ${feitas} de ${todas.length} refeições; backup em ${backup}`);
  }

  const json = JSON.stringify(report, null, 2);
  if (out) fs.writeFileSync(out, json);
  else process.stdout.write(json + "\n");
  console.error(`${report.modo}: ${report.totais.planos} planos, ${report.totais.bloqueados} bloqueados (${report.totais.convertiveis} convertíveis, ${report.totais.revisar} para revisar), ${report.totais.refeicoes_a_alterar} refeições a alterar`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : JSON.stringify(e));
  process.exit(1);
});
