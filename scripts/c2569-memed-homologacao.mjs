#!/usr/bin/env node
// Quadro #2569 — prova contra a HOMOLOGAÇÃO REAL da Memed (integrations.api.memed.com.br), com o código da própria edge function (_shared/memed/*.ts).
// Prescritor 100% fictício (CPF gerado com dígitos verificadores válidos, CRM inventado). Nenhum dado real. Imprime só o token truncado.
// Uso: MEMED_API_KEY=... MEMED_SECRET_KEY=... node scripts/c2569-memed-homologacao.mjs   (chaves públicas de homologação da documentação da Memed)
import { handleMemed } from "../supabase/functions/_shared/memed/handler.ts";
import { readConfig } from "../supabase/functions/_shared/memed/prescriber.ts";
import { confirmAndDownloadPdf } from "../supabase/functions/_shared/memed/client.ts";

const cfg = readConfig((k) => process.env[k]);
if (!cfg.apiKey || !cfg.secretKey) { console.error("faltam MEMED_API_KEY/MEMED_SECRET_KEY"); process.exit(2); }
if (cfg.env !== "homologacao") { console.error("este script só roda em homologação"); process.exit(2); }

const rnd = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 10));
function cpf() { // CPF válido (módulo 11), nunca todos iguais
  const d = rnd(9); if (d.every((x) => x === d[0])) d[0] = (d[0] + 1) % 10;
  for (let t = 9; t < 11; t++) { let s = 0; for (let i = 0; i < t; i++) s += d[i] * (t + 1 - i); d.push(((s * 10) % 11) % 10); }
  return d.join("");
}
const trunc = (t) => (t ? `${t.slice(0, 12)}…${t.slice(-6)} (${t.length} car.)` : String(t));
const stamp = Date.now().toString(36);
const PRO = { id: `vertexa-hml-prova-${stamp}`, name: "Prescritor Ficticio Vertexa", email: `prova.${stamp}@example.com`, type: "doctor",
  registry_number: `CRM-SP ${String(Math.floor(100000 + Math.random() * 899999))}`, cpf: cpf(), birth_date: "1980-02-03", council_uf: null };
const PAT = "11111111-1111-4111-8111-111111111111";
const ctx = (pro) => ({ clinic: { id: "22222222-2222-4222-8222-222222222222", name: "Clínica Fictícia" }, professional: pro,
  patient: { id: PAT, name: "Paciente Ficticio", email: null, birth_date: "1990-05-17", sex: "F" } });
const fetchLog = [];
const logFetch = async (u, i) => { const r = await fetch(u, i); fetchLog.push(`${i?.method ?? "GET"} ${u.replace(/api-key=[^&]+&secret-key=[^&]+/, "api-key=***&secret-key=***").replace(/token=[^&]+/, "token=***")} -> ${r.status}`); return r; };
const deps = (config, pro) => ({ config, fetch: logFetch, rpc: async () => ({ data: ctx(pro), error: null }), ingest: async () => ({ ok: false }),
  storage: { upload: async () => false, signedUrl: async () => null }, documentPdfPath: async () => null });
const call = (d, body) => handleMemed(new Request("https://local.test/memed-prescriber", { method: "POST", headers: { Authorization: "Bearer x" }, body: JSON.stringify(body) }), d);

console.log(`Prescritor fictício: ${PRO.name} | ${PRO.registry_number} | CPF ${PRO.cpf.slice(0, 3)}.***.***-${PRO.cpf.slice(9)} | external_id ${PRO.id}`);
let res = await call(deps(cfg, PRO), { action: "token", patient_id: PAT });
let a = await res.json();
console.log(`\n[1] 1ª chamada (prescritor novo → cadastra) HTTP ${res.status}`, a.token ? { token: trunc(a.token), env: a.env, script_url: a.script_url, patient: a.patient, workplace: a.workplace } : a);
res = await call(deps(cfg, PRO), { action: "token", patient_id: PAT });
let b = await res.json();
console.log(`\n[2] 2ª chamada (prescritor já existe → só busca) HTTP ${res.status}`, b.token ? { token: trunc(b.token), mesmoToken: b.token === a.token } : b);
console.log("\n[3] chamadas feitas à Memed nas duas etapas:\n   " + fetchLog.join("\n   "));
fetchLog.length = 0;

res = await call(deps({ ...cfg, apiKey: "chave-errada", secretKey: "segredo-errado" }, PRO), { action: "token", patient_id: PAT });
console.log(`\n[4] chave inválida HTTP ${res.status}`, await res.json(), "|", fetchLog.join(" ; ")); fetchLog.length = 0;

res = await call(deps(cfg, { ...PRO, cpf: null, birth_date: null }), { action: "token", patient_id: PAT });
console.log(`\n[5] perfil sem CPF/nascimento HTTP ${res.status}`, await res.json(), `| chamadas à Memed: ${fetchLog.length}`);

if (a.token) {
  const r = await confirmAndDownloadPdf(cfg, logFetch, "999999999", a.token);
  console.log(`\n[6] confirmar prescrição inexistente (id 999999999) com o token do prescritor ->`, r, "|", fetchLog.at(-1));
  const s = await fetch(a.script_url, { method: "HEAD" });
  console.log(`\n[7] script de homologação HEAD ${s.status} ${s.headers.get("content-type")}`);
}
