/* eslint-disable no-console */
// Quadro #3429 — Reprocessa planos alimentares importados ANTES do leitor de tabela com código (cabeçalho, códigos e kcal dentro dos itens;
// página da receita virando refeição). Hoje há 1 plano assim: nutrition_plans be9c6242-3a85-4469-9e84-15990dda5b08 (4 refeições).
//
//   Ensaio (padrão, só lê):   npx vite-node scripts/c3429-reimport-planos.ts -- --dry-run [--plan <uuid>] [--pdf <arquivo.pdf>]
//   Gravar:                   npx vite-node scripts/c3429-reimport-planos.ts -- --apply [--plan <uuid>] [--pdf <arquivo.pdf>] [--allow-text-fallback]
//   Desfazer:                 npx vite-node scripts/c3429-reimport-planos.ts -- --undo <arquivo-de-copia.json>
//
// Como funciona
//   1. Acha as refeições "achatadas" (item com o cabeçalho "Código / prato…" ou começando por código de prato).
//   2. Lê de novo com o leitor novo: do PDF original (vertexa_doc_reads.doc_path no bucket patient-documents; --pdf troca por um arquivo local),
//      e só se não houver PDF, do texto dos itens (--allow-text-fallback: PERDE o "+" do nome do prato; sem a flag não aplica).
//   3. Casa as refeições lidas com as gravadas (mesmo nome, mesma ordem; senão não mexe no plano) e calcula os valores por 100 g com a calculadora
//      (a mesma da Edge Function, sobre food_catalog + food_aliases + food_units — a migração 20261219170000 precisa estar aplicada).
//   4. --apply grava ANTES a cópia JSON (plano, refeições e meal_option_items) em --out (padrão /var/tmp/dizevolv-ops/c3429-reimport), depois
//      atualiza NO LUGAR (mesmo id da refeição: marcas do paciente e plano não mudam): items, calories, options, code, dish e meal_option_items das opções 1..N. Numa transação.
//   5. --undo devolve exatamente o que a cópia tem.
// Dado de saúde só passa pela memória e pela cópia em /var/tmp (fora do git); a saída é só contagens e códigos de prato.
// Acesso: Management API (token do cofre 1Password via `op read`, ou SUPABASE_ACCESS_TOKEN); chave de serviço só para baixar o PDF (api-keys da Management API).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { buildIndex, type CalcContext } from "../supabase/functions/_shared/foodcalc/calc";
import {
  buildApplySql, buildUndoSql, enrichPatches, lit, matchMeals, pagesFromStoredItems, readPlanPages,
  type Backup, type StoredMeal,
} from "../src/lib/domain/reimportPlan";

const PROJECT = process.env.SUPABASE_PROJECT_REF ?? "cdhjfyyuhmwrcuxqavib";
const TOKEN_REF = "op://avcgq2yxn7bfd2yl532pfikaxu/wcqzwy5k5p4wlrcioowphr2p4y/credential";
const BUCKET = "patient-documents";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function args(): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  const a = process.argv.slice(2).filter((x) => x !== "--");
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith("--")) continue;
    const k = a[i].slice(2);
    const nx = a[i + 1];
    if (nx === undefined || nx.startsWith("--")) out[k] = true;
    else { out[k] = nx; i++; }
  }
  return out;
}
const A = args();
const str = (k: string): string | undefined => (typeof A[k] === "string" ? (A[k] as string) : undefined);
function fail(msg: string): never { console.error(`ERRO: ${msg}`); process.exit(2); }

const APPLY = A["apply"] === true;
const UNDO = str("undo");
if (A["dry-run"] === true && (APPLY || UNDO)) fail("--dry-run não combina com --apply/--undo");
if (A["undo"] === true) fail("--undo precisa do arquivo de cópia");
if (APPLY && UNDO) fail("--apply e --undo juntos não fazem sentido");
const onlyPlan = str("plan");
if (onlyPlan && !UUID.test(onlyPlan)) fail("--plan não é um uuid");
const OUT = str("out") ?? "/var/tmp/dizevolv-ops/c3429-reimport";

// ------------------------------------------------------------------ banco (Management API)
let _token: string | null = null;
function token(): string {
  if (_token) return _token;
  _token = process.env.SUPABASE_ACCESS_TOKEN ?? execFileSync("op", ["read", TOKEN_REF], { encoding: "utf8" }).trim();
  return _token;
}
async function sql<T = unknown>(query: string): Promise<T> {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json", "User-Agent": "c3429-reimport-planos" },
    body: JSON.stringify({ query }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`SQL ${res.status}: ${body.replace(/\s+/g, " ").slice(0, 400)}`);
  return JSON.parse(body) as T;
}

async function serviceKey(): Promise<string> {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/api-keys?reveal=true`, { headers: { Authorization: `Bearer ${token()}`, "User-Agent": "c3429-reimport-planos" } });
  if (!res.ok) throw new Error(`api-keys ${res.status}`);
  const k = ((await res.json()) as Array<{ name: string; api_key: string }>).find((x) => x.name === "service_role")?.api_key;
  if (!k) throw new Error("service_role não encontrada");
  return k;
}

/** Texto por página do PDF — o mesmo que o unpdf da função devolve (conferido: idêntico no PDF real do plano). */
async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  const doc = await pdfjs.getDocument({ data: bytes, useSystemFonts: true, isEvalSupported: false }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    pages.push(tc.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : "") : "")).join(""));
  }
  return pages;
}

async function downloadPdf(path: string): Promise<Uint8Array | null> {
  const res = await fetch(`https://${PROJECT}.supabase.co/storage/v1/object/${BUCKET}/${path}`, { headers: { Authorization: `Bearer ${await serviceKey()}` } });
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
}

async function loadIndex() {
  try {
    const [foods, aliases, units] = await Promise.all([
      sql<CalcContext["foods"]>(`select id::text, name, taco_name, source, kcal_100::float8 as kcal_100, protein_100::float8 as protein_100, carb_100::float8 as carb_100, fat_100::float8 as fat_100, grams_per_unit::float8 as grams_per_unit, household_default, base_unit from public.food_catalog where clinic_id is null and active`),
      sql<CalcContext["aliases"]>(`select food_id::text, alias_norm from public.food_aliases`),
      sql<CalcContext["units"]>(`select food_id::text, unit_norm, grams::float8 as grams from public.food_units`),
    ]);
    return buildIndex({ foods, aliases, units });
  } catch (e) {
    throw new Error(`calculadora indisponível (a migração 20261219170000 está aplicada?): ${(e as Error).message}`);
  }
}

interface Candidate { plan_id: string; patient_id: string; meals: StoredMeal[] }

async function findCandidates(): Promise<Candidate[]> {
  const rows = await sql<Array<{ plan_id: string; patient_id: string; id: string; name: string | null; time: string | null; items: string[] | null; calories: number | null; order_index: number | null; options: unknown }>>(`
    select np.id::text as plan_id, np.patient_id::text, m.id::text, m.name, m.time, m.items, m.calories, m.order_index, m.options
      from public.meals m join public.nutrition_plans np on np.id = m.nutrition_plan_id
     where ${onlyPlan ? `np.id = ${lit(onlyPlan)} and ` : ""}exists (select 1 from unnest(m.items) i where i ~* 'c[oó]digo\\s*/\\s*prato' or i ~ '^[A-Za-z]{1,2}[0-9]{1,2}\\s*[·.:–—-]\\s*\\S')
     order by np.created_at, m.order_index`);
  const by = new Map<string, Candidate>();
  for (const r of rows) {
    const c = by.get(r.plan_id) ?? { plan_id: r.plan_id, patient_id: r.patient_id, meals: [] };
    c.meals.push({ id: r.id, name: r.name, time: r.time, items: r.items, calories: r.calories, order_index: r.order_index, options: r.options });
    by.set(r.plan_id, c);
  }
  // o plano inteiro (todas as refeições), para casar por ordem e para a cópia; code/dish só existem depois da migração
  type Row = { id: string; name: string | null; time: string | null; items: string[] | null; calories: number | null; order_index: number | null; options: unknown; code?: string | null; dish?: string | null };
  for (const c of by.values()) {
    const base = `from public.meals where nutrition_plan_id = ${lit(c.plan_id)} order by order_index, id`;
    c.meals = await sql<Row[]>(`select id::text, name, time, items, calories, order_index, options, code, dish ${base}`).catch(() =>
      sql<Row[]>(`select id::text, name, time, items, calories, order_index, options ${base}`));
  }
  return [...by.values()];
}

async function pagesFor(c: Candidate): Promise<{ pages: string[]; from: "pdf" | "texto" } | null> {
  const local = str("pdf");
  if (local) return { pages: await pdfPages(new Uint8Array(readFileSync(local))), from: "pdf" };
  const [rd] = await sql<Array<{ doc_path: string | null }>>(`select doc_path from public.vertexa_doc_reads where patient_id = ${lit(c.patient_id)} and kind = 'dieta' and status = 'confirmado' and doc_path is not null order by created_at desc limit 1`);
  if (rd?.doc_path) {
    const bytes = await downloadPdf(rd.doc_path);
    if (bytes) return { pages: await pdfPages(bytes), from: "pdf" };
  }
  return A["allow-text-fallback"] === true ? { pages: pagesFromStoredItems(c.meals), from: "texto" } : null;
}

async function backupOf(c: Candidate): Promise<Backup> {
  const ids = c.meals.map((m) => lit(m.id)).join(", ");
  const items = await sql<Array<Record<string, unknown>>>(`select id::text, meal_id::text, option_index, position, name, quantity, unit, grams_per_unit, kcal_100g, protein_100g, carb_100g, fat_100g, optional, source, created_at from public.meal_option_items where meal_id in (${ids}) order by meal_id, option_index, position`);
  return { plan_id: c.plan_id, taken_at: new Date().toISOString(), meals: c.meals as Backup["meals"], option_items: items };
}

async function main() {
  if (UNDO) {
    if (!existsSync(UNDO)) fail(`arquivo de cópia não existe: ${UNDO}`);
    const b = JSON.parse(readFileSync(UNDO, "utf8")) as Backup;
    if (!UUID.test(b.plan_id) || !Array.isArray(b.meals) || !Array.isArray(b.option_items)) fail("arquivo de cópia inválido");
    await sql(buildUndoSql(b));
    console.log(`desfeito: plano ${b.plan_id}, ${b.meals.length} refeições, ${b.option_items.length} itens estruturados devolvidos`);
    return;
  }
  const cands = await findCandidates();
  console.log(`planos achatados encontrados: ${cands.length}${onlyPlan ? ` (filtro ${onlyPlan})` : ""}`);
  if (cands.length === 0) return;
  let ix: Awaited<ReturnType<typeof loadIndex>> | null = null;
  try { ix = await loadIndex(); } catch (e) {
    if (APPLY) throw e;
    console.log(`AVISO: ${(e as Error).message}. O ensaio segue sem os valores por 100 g.`);
  }
  mkdirSync(OUT, { recursive: true });
  let applied = 0, skipped = 0;
  for (const c of cands) {
    const src = await pagesFor(c);
    if (!src) { console.log(`- plano ${c.plan_id}: SEM PDF original; nada feito (use --pdf <arquivo> ou --allow-text-fallback)`); skipped++; continue; }
    const read = readPlanPages(src.pages);
    if (!read) { console.log(`- plano ${c.plan_id}: o leitor não reconheceu a tabela (${src.from}); nada feito`); skipped++; continue; }
    const patches = matchMeals(c.meals, read.meals);
    if (!patches) { console.log(`- plano ${c.plan_id}: as refeições lidas (${read.meals.length}) não casam com as gravadas (${c.meals.length}); nada feito`); skipped++; continue; }
    const rich = ix ? await enrichPatches(patches, ix) : patches;
    const nItems = rich.reduce((n, p) => n + (p.meal.optionItems ?? []).reduce((m, o) => m + o.items.length, 0), 0);
    const nNull = rich.reduce((n, p) => n + (p.meal.optionItems ?? []).reduce((m, o) => m + o.items.filter((i) => i.kcal_100g == null).length, 0), 0);
    console.log(`- plano ${c.plan_id} (lido do ${src.from}${src.from === "texto" ? ", COM PERDAS no nome do prato" : ""}): ${rich.length} refeições, ${rich.map((p) => `${p.name}: ${[p.meal.code, ...(p.meal.options ?? []).map((o) => o.code)].join("/")}`).join("; ")}; ${nItems} itens estruturados, ${nNull} sem valores`);
    if (!APPLY) continue;
    const backup = await backupOf(c);
    const file = join(OUT, `c3429-reimport-${c.plan_id}-${backup.taken_at.replace(/[:.]/g, "-")}.json`);
    writeFileSync(file, JSON.stringify(backup, null, 1));
    console.log(`  cópia gravada: ${file}`);
    await sql(buildApplySql(rich));
    const [chk] = await sql<Array<{ meals: number; items: number }>>(`select (select count(*) from public.meals where nutrition_plan_id = ${lit(c.plan_id)} and code is not null)::int as meals, (select count(*) from public.meal_option_items where meal_id in (select id from public.meals where nutrition_plan_id = ${lit(c.plan_id)}))::int as items`);
    console.log(`  aplicado: ${chk.meals} refeições com código, ${chk.items} itens estruturados no banco. Desfazer: --undo ${file}`);
    applied++;
  }
  console.log(APPLY ? `fim: ${applied} aplicados, ${skipped} sem alteração` : `ensaio: nada foi gravado (use --apply). ${skipped} plano(s) não aplicáveis como estão.`);
}

main().catch((e) => { console.error(`ERRO: ${(e as Error).message}`); process.exit(1); });
