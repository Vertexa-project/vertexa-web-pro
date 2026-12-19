// Sementes da calculadora (Quadro #3429): aliases, medidas e alimentos que faltam na TACO. FONTE ÚNICA: a migração
// 20261219170000_c3429_plano_alimentar_5_1.sql traz o bloco gerado por seedSql() (um teste confere que são idênticos).
// Referências dos alimentos novos (valores por 100 g/ml; TACO 4ª ed. / TBCA / rótulos médios do mercado, a nutricionista pode trocar por rótulo da clínica):
//   Leite desnatado: TACO "Leite, de vaca, desnatado, UHT" ≈ 35 kcal, P 3,4, C 4,9, G 0,2 (a linha "Leite desnatado" da base está sem valores).
//   Leite integral: TACO "Leite, de vaca, integral" ≈ 61 kcal, P 3,2, C 4,7, G 3,3.
//   Whey protein: rótulo médio (30 g ≈ 120 kcal, 24 g de proteína) → 400 kcal, P 80, C 8, G 6.
//   Requeijão light: rótulo médio ≈ 170 kcal, P 9, C 5, G 12.
//   Farinha panko seca: rótulo médio ≈ 367 kcal (30 g = 110 kcal, como na receita do plano), P 11, C 76, G 1,5.
//   Salada mista (genérica): ≈ 30 kcal (o plano usa 100 g = 30 kcal, com tempero leve), P 1,5, C 6, G 0,3.
import { norm } from "./normalize.ts";
import type { UnitKey } from "./units.ts";

export interface NewFood { name: string; source: "TBCA" | "rotulo_medio"; kcal: number; p: number; c: number; f: number; gpu: number | null; household: string | null; base: "g" | "ml"; category: string }
export const NEW_FOODS: NewFood[] = [
  { name: "Leite desnatado (TBCA)", source: "TBCA", kcal: 35, p: 3.4, c: 4.9, f: 0.2, gpu: 200, household: "1 copo (200 ml)", base: "ml", category: "laticínios" },
  { name: "Leite integral (TBCA)", source: "TBCA", kcal: 61, p: 3.2, c: 4.7, f: 3.3, gpu: 200, household: "1 copo (200 ml)", base: "ml", category: "laticínios" },
  { name: "Whey protein (rótulo médio)", source: "rotulo_medio", kcal: 400, p: 80, c: 8, f: 6, gpu: 30, household: "1 scoop (30 g)", base: "g", category: "suplementos" },
  { name: "Requeijão light (rótulo médio)", source: "rotulo_medio", kcal: 170, p: 9, c: 5, f: 12, gpu: 20, household: "1 col. sopa (20 g)", base: "g", category: "laticínios" },
  { name: "Farinha panko seca (rótulo médio)", source: "rotulo_medio", kcal: 367, p: 11, c: 76, f: 1.5, gpu: null, household: null, base: "g", category: "farináceos" },
  { name: "Salada mista (genérica)", source: "TBCA", kcal: 30, p: 1.5, c: 6, f: 0.3, gpu: 100, household: "1 prato de sobremesa (100 g)", base: "g", category: "hortaliças" },
];

/** Referência de um alimento: número TACO ("T", 182) ou nome de um alimento novo ("N"). */
export type Ref = ["T", number] | ["N", string];
const T = (n: number): Ref => ["T", n];
const N = (name: string): Ref => ["N", name];
const LD = N("Leite desnatado (TBCA)"), LI = N("Leite integral (TBCA)"), WH = N("Whey protein (rótulo médio)"), RQ = N("Requeijão light (rótulo médio)"), PK = N("Farinha panko seca (rótulo médio)"), SM = N("Salada mista (genérica)");

// alias (texto como o plano/paciente escreve) → alimento. Só nomes inequívocos; ambíguo fica sem alias (o app pede a escolha).
export const ALIASES: Array<[string, Ref]> = [
  ["arroz", T(3)], ["arroz branco", T(3)], ["arroz cozido", T(3)], ["arroz branco cozido", T(3)], ["arroz integral", T(1)], ["arroz integral cozido", T(1)],
  ["feijão", T(561)], ["feijão cozido", T(561)], ["feijão carioca", T(561)], ["feijão carioca cozido", T(561)], ["feijão preto cozido", T(567)],
  ["frango", T(410)], ["frango grelhado", T(410)], ["peito de frango", T(410)], ["peito de frango grelhado", T(410)], ["frango pronto", T(410)], ["filé de frango grelhado", T(410)],
  ["frango desfiado", T(408)], ["frango desfiado cozido", T(408)],
  ["patinho moído cozido", T(377)], ["patinho moído", T(377)], ["patinho", T(377)], ["carne magra", T(377)], ["carne bovina magra", T(377)], ["carne moída", T(377)], ["carne moída magra", T(377)],
  ["ovo", T(488)], ["ovos", T(488)], ["ovo cozido", T(488)], ["ovo para empanar", T(488)], ["ovo inteiro", T(488)], ["clara", T(486)], ["claras", T(486)], ["clara de ovo", T(486)],
  ["pão integral", T(52)], ["pão de forma integral", T(52)], ["pão francês", T(53)], ["pão", T(53)],
  ["banana", T(182)], ["aveia", T(7)], ["aveia em flocos", T(7)],
  ["iogurte", T(448)], ["iogurte natural", T(448)],
  ["maçã", T(222)], ["mamão", T(225)], ["tomate", T(157)],
  ["queijo minas", T(461)], ["queijo minas frescal", T(461)], ["queijo muçarela", T(463)], ["queijo mussarela", T(463)],
  ["batata cozida", T(91)], ["batata inglesa cozida", T(91)], ["batata doce", T(88)], ["batata doce cozida", T(88)],
  ["azeite", T(260)], ["azeite de oliva", T(260)],
  ["castanha", T(588)], ["castanhas", T(588)], ["castanha de caju", T(588)], ["castanha do pará", T(589)],
  ["amendoim", T(558)], ["amendoim torrado", T(558)],
  ["legumes", T(546)], ["legumes cozidos", T(546)], ["legumes variados", T(546)],
  ["cenoura", T(110)], ["brócolis", T(100)], ["alface", T(79)], ["abobrinha", T(70)],
  ["salada", SM], ["salada mista", SM], ["tomate e folhas", SM], ["folhas verdes", SM],
  ["leite desnatado", LD], ["leite", LI], ["leite integral", LI],
  ["whey", WH], ["whey protein", WH], ["proteína em pó", WH],
  ["requeijão", RQ], ["requeijão light", RQ],
  ["panko", PK], ["panko seca", PK], ["farinha panko", PK], ["farinha panko seca", PK],
];

// medidas: food = null → genérica (qualquer alimento); senão a do alimento (sobrepõe a genérica e a da base)
export const UNITS: Array<[Ref | null, UnitKey, number]> = [
  [null, "col_sopa", 15], [null, "col_sobremesa", 10], [null, "col_cha", 5], [null, "xicara", 240], [null, "copo", 200],
  [T(182), "un", 86], [T(488), "un", 50], [T(486), "un", 33], [T(52), "fatia", 25], [T(53), "un", 50], [T(222), "un", 130], [T(225), "fatia", 150],
  [T(461), "fatia", 30], [T(463), "fatia", 20], [T(157), "un", 100], [T(448), "pote", 170], [T(448), "un", 170],
  [T(3), "col_sopa", 25], [T(561), "concha", 80], [T(7), "col_sopa", 10], [T(558), "col_sopa", 15], [T(260), "col_sopa", 13], [T(260), "col_cha", 5],
  [LD, "copo", 200], [LD, "xicara", 240], [LI, "copo", 200], [LI, "xicara", 240], [WH, "scoop", 30], [WH, "col_sopa", 15], [RQ, "col_sopa", 20],
];

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const refSql = (r: Ref) => (r[0] === "T" ? `'T', ${q(String(r[1]))}` : `'N', ${q(r[1])}`);
const JOIN = "join public.food_catalog f on (v.k = 'T' and f.source = 'TACO' and f.taco_number = v.r::int) or (v.k = 'N' and f.source in ('TBCA', 'rotulo_medio') and f.name = v.r)";

/** Bloco SQL idempotente das sementes (alimentos novos, aliases e medidas). */
export function seedSql(): string {
  const foods = NEW_FOODS.map((f) => `  (${q(f.name)}, ${q(f.source)}, ${f.kcal}, ${f.p}, ${f.c}, ${f.f}, ${f.gpu ?? "null"}, ${f.household ? q(f.household) : "null"}, ${q(f.base)}, ${q(f.category)})`).join(",\n");
  const aliases = ALIASES.map(([a, r]) => `  (${q(norm(a))}, ${refSql(r)})`).join(",\n");
  const units = UNITS.map(([r, u, g]) => (r ? `  (${refSql(r)}, ${q(u)}, ${g})` : `  (null, null, ${q(u)}, ${g})`)).join(",\n");
  return `insert into public.food_catalog (name, source, kcal_100, protein_100, carb_100, fat_100, grams_per_unit, household_default, base_unit, category)
select v.* from (values
${foods}
) v(name, source, kcal_100, protein_100, carb_100, fat_100, grams_per_unit, household_default, base_unit, category)
where not exists (select 1 from public.food_catalog c where c.source = v.source and c.name = v.name);

insert into public.food_aliases (food_id, alias_norm)
select f.id, v.alias from (values
${aliases}
) v(alias, k, r) ${JOIN}
on conflict (alias_norm) do nothing;

insert into public.food_units (food_id, unit_norm, grams)
select f.id, v.unit, v.grams from (values
${units}
) v(k, r, unit, grams) left join public.food_catalog f on (v.k = 'T' and f.source = 'TACO' and f.taco_number = v.r::int) or (v.k = 'N' and f.source in ('TBCA', 'rotulo_medio') and f.name = v.r)
where (v.k is null or f.id is not null)
  and not exists (select 1 from public.food_units u where u.food_id is not distinct from f.id and u.unit_norm = v.unit);
`;
}
