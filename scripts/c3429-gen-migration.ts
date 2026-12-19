// Gera o bloco SEED da migração 20261219170000 a partir de supabase/functions/_shared/foodcalc/seed.ts (fonte única).
//   npx vite-node scripts/c3429-gen-migration.ts            → regrava só o trecho entre "-- BEGIN SEED" e "-- END SEED"
import { readFileSync, writeFileSync } from "node:fs";
import { seedSql } from "../supabase/functions/_shared/foodcalc/seed";

const file = new URL("../supabase/migrations/20261219170000_c3429_plano_alimentar_5_1.sql", import.meta.url).pathname;
const sql = readFileSync(file, "utf8");
const a = sql.indexOf("-- BEGIN SEED");
const b = sql.indexOf("-- END SEED");
if (a < 0 || b < 0) throw new Error("marcadores BEGIN/END SEED não encontrados");
const head = sql.slice(0, sql.indexOf("\n", a) + 1);
writeFileSync(file, head + seedSql() + sql.slice(b));
console.log("bloco SEED regravado");
