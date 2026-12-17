// Gera supabase/migrations/20261217150000_c3183_guia_ic.sql = cabeça (scripts/c3183/migration-head.sql) + biblioteca semente (JSON do guia).
// Uso: node scripts/c3183/build-migration.mjs   (rode de novo quando o texto da biblioteca mudar; a migration NÃO é aplicada por este script)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const head = readFileSync(join(root, "scripts/c3183/migration-head.sql"), "utf8");
const lib = JSON.parse(readFileSync(join(root, "supabase/functions/_shared/guiaIc/biblioteca-ic.json"), "utf8"));
const json = JSON.stringify(lib);
if (json.includes("$seed$")) throw new Error("JSON contém o delimitador $seed$");
if (!head.includes("__SEED_JSON__")) throw new Error("marcador __SEED_JSON__ ausente");
writeFileSync(join(root, "supabase/migrations/20261217150000_c3183_guia_ic.sql"), head.replace("__SEED_JSON__", json));
console.log("ok", json.length, "bytes de seed");
