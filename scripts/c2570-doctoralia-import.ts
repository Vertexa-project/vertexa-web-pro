/* eslint-disable no-console */
// Quadro #2570 · Entrega 1 — Importa a exportação da Doctoralia para uma clínica do Vertexa.
//
//   Ensaio (só lê; imprime contagens):  npx vite-node scripts/c2570-doctoralia-import.ts -- --data <pasta> --clinic <uuid> --dry-run
//   Gravar (precisa de --apply):        ... --data <pasta> --clinic <uuid> --apply [--run <uuid>]
//   Desfazer tudo da clínica:           ... --clinic <uuid> --undo --apply     (ou --run <uuid> para um lote só)
//
// Opções: --actor <profile uuid> (admin da clínica que "assina" a importação; padrão: o profissional, se for admin, senão o dono)
//         --professional <professional uuid> (padrão: profissional "Juliana Santiago" da clínica; --professional-name "Nome" troca)
//         --unit-map online=<uuid>,riopreto=<uuid>,manaus=<uuid> (padrão: achados pelo nome/telemedicina na clínica)
//         --no-files (não sobe anexos)
// A pasta de dados tem pac/patients.csv, cons_a/patients_appointments.csv, ehr/HealthRecords/{patients_ehr.csv,patients_ehr_attachments.csv,Attachments/}.
// Dado de saúde só passa pela memória do processo: nada é gravado em disco nem impresso (saída = contagens e motivos).
// Acesso: Management API (token do cofre 1Password via `op read`, ou SUPABASE_ACCESS_TOKEN) e, só para anexos, a chave de serviço do projeto.
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  classifyPatients, parseCsv, parsePatients, planAppointments, planFiles, planNotes, resolveUnits, storageName,
  type ExistingKey, type UnitKey,
} from "../src/lib/domain/doctoraliaImport";

const PROJECT = process.env.SUPABASE_PROJECT_REF ?? "cdhjfyyuhmwrcuxqavib";
const TOKEN_REF = "op://avcgq2yxn7bfd2yl532pfikaxu/wcqzwy5k5p4wlrcioowphr2p4y/credential";
const BUCKET = "patient-documents";

// ------------------------------------------------------------------ argumentos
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
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function fail(msg: string): never { console.error(`ERRO: ${msg}`); process.exit(2); }

const clinic = str("clinic") ?? fail("--clinic <uuid> é obrigatório");
if (!UUID.test(clinic)) fail("--clinic não é um uuid");
const APPLY = A["apply"] === true;
const UNDO = A["undo"] === true;
if (A["dry-run"] === true && APPLY) fail("--dry-run e --apply juntos não fazem sentido");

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
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json", "User-Agent": "c2570-doctoralia-import" },
    body: JSON.stringify({ query }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`SQL ${res.status}: ${body.replace(/\s+/g, " ").slice(0, 400)}`);
  return JSON.parse(body) as T;
}
const lit = (s: string): string => `'${s.replace(/'/g, "''")}'`;
function dollar(json: unknown): string {
  const text = JSON.stringify(json);
  let tag = "dz";
  while (text.includes(`$${tag}$`)) tag += "x";
  return `$${tag}$${text}$${tag}$::jsonb`;
}
/** Chama uma RPC como o admin indicado (claims só dentro desta instrução, como o PostgREST faria). */
async function rpc<T = { results: Array<{ status: string; reason?: string }> }>(actorAuthId: string, fn: string, ...params: string[]): Promise<T> {
  const claims = JSON.stringify({ sub: actorAuthId, role: "authenticated" });
  const q = `select public.${fn}(${params.join(", ")}) as r from (select set_config('request.jwt.claims', ${lit(claims)}, true), set_config('request.jwt.claim.sub', ${lit(actorAuthId)}, true) ) c`;
  const rows = await sql<Array<{ r: T }>>(q);
  return rows[0].r;
}

// ------------------------------------------------------------------ contexto da clínica (só leitura)
interface Ctx {
  actorProfile: string;
  actorAuth: string;
  professionalId: string;
  professionalName: string;
  units: { id: string; name: string; is_telemedicine: boolean }[];
  services: { id: string; name: string }[];
}
async function loadCtx(): Promise<Ctx> {
  const profName = str("professional-name") ?? "Juliana Santiago";
  const [r] = await sql<Array<{ units: Ctx["units"]; services: Ctx["services"]; pros: Array<{ id: string; profile_id: string; name: string; admin: boolean }>; owner: string | null; clinic: string | null }>>(`
    select
      (select coalesce(json_agg(json_build_object('id', id, 'name', name, 'is_telemedicine', is_telemedicine)), '[]') from public.clinic_units where clinic_id = ${lit(clinic)}) as units,
      (select coalesce(json_agg(json_build_object('id', id, 'name', name)), '[]') from public.fin_services where clinic_id = ${lit(clinic)} and is_active) as services,
      (select coalesce(json_agg(json_build_object('id', pr.id, 'profile_id', pr.profile_id, 'name', p.full_name, 'admin', pr.clinic_role = 'admin')), '[]')
         from public.professionals pr join public.profiles p on p.id = pr.profile_id where pr.clinic_id = ${lit(clinic)} and coalesce(pr.status, 'active') = 'active') as pros,
      (select owner_profile_id::text from public.clinics where id = ${lit(clinic)}) as owner,
      (select name from public.clinics where id = ${lit(clinic)}) as clinic`);
  if (!r.clinic) fail("clínica não encontrada");
  const pro = str("professional")
    ? r.pros.find((p) => p.id === str("professional"))
    : r.pros.find((p) => p.name.toLowerCase().includes(profName.toLowerCase())) ?? r.pros[0];
  if (!pro) fail("nenhum profissional ativo na clínica (use --professional)");
  const actorProfile = str("actor") ?? (pro.admin ? pro.profile_id : r.owner ?? r.pros.find((p) => p.admin)?.profile_id);
  if (!actorProfile) fail("sem admin para assinar a importação (use --actor)");
  const [a] = await sql<Array<{ auth_user_id: string | null }>>(`select auth_user_id::text from public.profiles where id = ${lit(actorProfile)}`);
  if (!a?.auth_user_id) fail("o admin escolhido não tem login (auth_user_id); use --actor");
  console.log(`Clínica: ${r.clinic}`);
  return { actorProfile, actorAuth: a.auth_user_id, professionalId: pro.id, professionalName: pro.name, units: r.units, services: r.services };
}

function unitMap(ctx: Ctx): Partial<Record<UnitKey, string>> {
  const base = resolveUnits(ctx.units);
  const over = str("unit-map");
  if (over) for (const kv of over.split(",")) {
    const [k, v] = kv.split("=");
    if (!["online", "riopreto", "manaus"].includes(k) || !UUID.test(v ?? "")) fail(`--unit-map inválido: ${kv}`);
    base[k as UnitKey] = v;
  }
  return base;
}

// ------------------------------------------------------------------ leitura dos arquivos
function readCsv(path: string) {
  if (!existsSync(path)) fail(`arquivo não encontrado: ${path}`);
  return parseCsv(readFileSync(path, "utf8"));
}
const tally = (list: { reason: string }[]): string =>
  Object.entries(list.reduce<Record<string, number>>((m, s) => ((m[s.reason] = (m[s.reason] ?? 0) + 1), m), {})).map(([k, v]) => `${k}=${v}`).join(", ") || "nenhuma";
const count = <T,>(list: T[], f: (x: T) => string): string =>
  Object.entries(list.reduce<Record<string, number>>((m, x) => ((m[f(x)] = (m[f(x)] ?? 0) + 1), m), {})).sort().map(([k, v]) => `${k}=${v}`).join(", ") || "nenhum";

async function main() {
  const ctx = await loadCtx();
  if (UNDO) return undo(ctx);

  const data = str("data") ?? fail("--data <pasta> é obrigatório");
  const hr = join(data, "ehr", "HealthRecords");
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const pats = parsePatients(readCsv(join(data, "pac", "patients.csv")), today);
  const patientIds = new Set(pats.rows.map((r) => r.source_id));
  const units = unitMap(ctx);
  const appts = planAppointments(readCsv(join(data, "cons_a", "patients_appointments.csv")), { patientIds, unitIds: units, services: ctx.services, now });
  const notesPlan = planNotes(readCsv(join(hr, "patients_ehr.csv")).filter((r) => patientIds.has(r["patientId"])));
  const apptIds = new Set(appts.rows.map((a) => a.source_id));
  const files = planFiles(readCsv(join(hr, "patients_ehr_attachments.csv")), patientIds);
  const episodeStart = readEpisodeStarts(hr);
  const missingFile = files.rows.filter((f) => !existsSync(join(hr, f.rel_path)));
  const bytes = files.rows.reduce((s, f) => s + (existsSync(join(hr, f.rel_path)) ? statSync(join(hr, f.rel_path)).size : 0), 0);

  // duplicados contra a clínica (só leitura: as chaves vêm de patient_import_dedupe_keys)
  const existing = await rpc<ExistingKey[]>(ctx.actorAuth, "patient_import_dedupe_keys", lit(clinic));
  const cls = classifyPatients(pats.rows, existing);
  const nNew = cls.filter((c) => c.status === "novo").length;
  const dups = cls.filter((c) => c.status === "existente");
  const seps = cls.filter((c) => c.status === "separado");
  // chave repetida com OUTRA pessoa: cadastro próprio, sem a chave repetida (que vai só como texto na ficha de cadastro)
  const byId = new Map(cls.map((c) => [c.source_id, c]));
  const importRows = pats.rows.map((r) => {
    const c = byId.get(r.source_id);
    if (c?.status !== "separado") return { ...r, force: false };
    const lines: string[] = [];
    if (c.strip?.includes("email") && r.email) lines.push(`E-mail informado na Doctoralia (repetido com outro cadastro): ${r.email}`);
    if (c.strip?.includes("cpf") && r.cpf) lines.push(`CPF informado na Doctoralia (repetido com outro cadastro): ${r.cpf}`);
    if (lines.length) pats.extras.set(r.source_id, [pats.extras.get(r.source_id), ...lines].filter(Boolean).join("\n"));
    return { ...r, email: c.strip?.includes("email") ? null : r.email, cpf: c.strip?.includes("cpf") ? null : r.cpf, force: !!c.force };
  });

  console.log(`\n== ${APPLY ? "GRAVAR" : "ENSAIO (nada é gravado)"} ==`);
  console.log(`Profissional das consultas: ${ctx.professionalName}`);
  console.log(`Unidades: online=${units.online ? "ok" : "SEM"} riopreto=${units.riopreto ? "ok" : "SEM"} manaus=${units.manaus ? "ok" : "SEM"}`);
  console.log(`\nPACIENTES  linhas=${pats.rows.length + pats.skipped.length}  entram=${pats.rows.length}  novos=${nNew}  mesma pessoa de cadastro que já existe (só liga)=${dups.length} [${tally(dups.map((d) => ({ reason: `${d.reason}/${d.where}` })))}]  chave repetida com outra pessoa (cadastro próprio)=${seps.length} [${tally(seps.map((d) => ({ reason: `${d.reason}/${d.where}` })))}]`);
  console.log(`  não entram: ${tally(pats.skipped)}`);
  console.log(`  campos inválidos deixados de fora (cadastro entra mesmo assim): ${JSON.stringify(pats.dropped)}`);
  console.log(`  fichas de cadastro com observações/endereço (viram nota): ${pats.extras.size}`);
  console.log(`\nCONSULTAS  entram=${appts.rows.length}  não entram: ${tally(appts.skipped)}`);
  console.log(`  por situação: ${count(appts.rows, (a) => a.situation)}`);
  console.log(`  por unidade: ${count(appts.rows, (a) => (a.unit_key ?? "?") + (a.unit_id ? "" : "(sem unidade na clínica)"))}`);
  console.log(`  serviço sem correspondência na clínica (entram sem serviço, título guarda o nome): ${appts.noService}`);
  console.log(`  período: ${appts.rows.map((a) => a.starts_at).sort()[0]?.slice(0, 10)} a ${appts.rows.map((a) => a.starts_at).sort().at(-1)?.slice(0, 10)}`);
  console.log(`\nNOTAS CLÍNICAS  episódios=${notesPlan.rows.length}  ligadas a uma consulta que entra=${notesPlan.rows.filter((n) => n.appointment_source_id && apptIds.has(n.appointment_source_id)).length}  não entram: ${tally(notesPlan.skipped)}`);
  console.log(`ANEXOS  entram=${files.rows.length} (${(bytes / 1048576).toFixed(1)} MB)  não entram: ${tally(files.skipped)}  arquivo ausente na pasta: ${missingFile.length}`);
  if (!APPLY) { console.log("\nNada foi gravado. Para gravar: repita o comando com --apply (em vez de --dry-run)."); return; }
  if (missingFile.length) fail("há anexo listado que não está na pasta; corrija antes de gravar");

  const run = str("run") ?? randomUUID();
  const out = { patients: { importado: 0, existente: 0, ja_importado: 0, erro: [] as { reason: string }[] }, appts: { importado: 0, ja_importado: 0, erro: [] as { reason: string }[] },
    notes: { importado: 0, ja_importado: 0, erro: [] as { reason: string }[] }, files: { importado: 0, ja_importado: 0, erro: [] as { reason: string }[] } };
  const bump = (bucket: { importado: number; ja_importado: number; erro: { reason: string }[]; existente?: number }, results: Array<{ status: string; reason?: string }>) => {
    for (const r of results) {
      if (r.status === "erro") bucket.erro.push({ reason: r.reason ?? "?" });
      else if (r.status === "existente") bucket.existente = (bucket.existente ?? 0) + 1;
      else if (r.status === "ja_importado") bucket.ja_importado++;
      else bucket.importado++;
    }
  };
  const chunks = <T,>(l: T[], n: number): T[][] => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, (i + 1) * n));
  const pro = lit(ctx.professionalId);

  console.log(`\nLote ${run}`);
  for (const c of chunks(importRows, 400)) bump(out.patients, (await rpc(ctx.actorAuth, "doctoralia_import_patients", lit(clinic), lit(run), dollar(c))).results);
  console.log(`pacientes: ${JSON.stringify({ ...out.patients, erro: tally(out.patients.erro) })}`);
  for (const c of chunks(appts.rows, 150)) bump(out.appts, (await rpc(ctx.actorAuth, "doctoralia_import_appointments", lit(clinic), lit(run), pro, dollar(c))).results);
  console.log(`consultas: ${JSON.stringify({ ...out.appts, erro: tally(out.appts.erro) })}`);

  const noteRows = [
    ...notesPlan.rows.map((n) => ({ source_id: n.source_id, patient_source_id: n.patient_source_id, appointment_source_id: n.appointment_source_id, at: n.at, text: n.text })),
    // Ficha de cadastro: no dia do 1º registro do paciente (consulta ou episódio), para não virar "consulta de hoje".
    ...[...pats.extras].map(([pid, text]) => ({ source_id: `cad:${pid}`, patient_source_id: pid, appointment_source_id: null, at: firstAt(pid, appts.rows, notesPlan.rows) ?? new Date(now.getTime() - 60_000).toISOString(), text: `Ficha de cadastro da Doctoralia\n${text}` })),
  ];
  for (const c of chunks(noteRows, 40)) bump(out.notes, (await rpc(ctx.actorAuth, "doctoralia_import_notes", lit(clinic), lit(run), pro, dollar(c))).results);
  console.log(`notas: ${JSON.stringify({ ...out.notes, erro: tally(out.notes.erro) })}`);

  if (A["no-files"] !== true && files.rows.length) {
    const map = await rpc<Record<string, string>>(ctx.actorAuth, "doctoralia_import_map", lit(clinic), lit("patient"));
    const key = await serviceKey();
    const rows: unknown[] = [];
    const done = await rpc<Record<string, string>>(ctx.actorAuth, "doctoralia_import_map", lit(clinic), lit("file"));
    for (const f of files.rows) {
      if (done[f.source_id]) { out.files.ja_importado++; continue; }   // já importado: não sobe de novo
      const pid = map[f.patient_source_id];
      if (!pid) { out.files.erro.push({ reason: "paciente_fora_da_lista" }); continue; }
      const buf = readFileSync(join(hr, f.rel_path));
      const path = `${pid}/doctoralia-${createHash("sha1").update(f.rel_path).digest("hex").slice(0, 10)}-${storageName(f.name)}`;
      const up = await fetch(`https://${PROJECT}.supabase.co/storage/v1/object/${BUCKET}/${path}`, {
        method: "POST", headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": f.mime, "x-upsert": "true" }, body: buf,
      });
      if (!up.ok) { out.files.erro.push({ reason: `upload_${up.status}` }); continue; }
      rows.push({ source_id: f.source_id, patient_source_id: f.patient_source_id, title: f.name, file_path: path, mime_type: f.mime, size: buf.length, at: episodeStart.get(f.episode_id) ?? noteAt(notesPlan.rows, f.episode_id) });
    }
    for (const c of chunks(rows, 20)) bump(out.files, (await rpc(ctx.actorAuth, "doctoralia_import_files", lit(clinic), lit(run), pro, dollar(c))).results);
    console.log(`anexos: ${JSON.stringify({ ...out.files, erro: tally(out.files.erro) })}`);
  }
  console.log(`\nPara desfazer: --clinic ${clinic} --undo --apply${str("run") ? "" : ` --run ${run}`}`);
}

/** Início de cada episódio pelo FHIR (patients-*.ndjson): episódio só com anexo não aparece no CSV das notas. */
function readEpisodeStarts(hr: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of readdirSync(hr).filter((n) => /^patients-\d+\.ndjson$/.test(n))) {
    for (const line of readFileSync(join(hr, f), "utf8").split("\n")) {
      if (!line.trim()) continue;
      for (const e of (JSON.parse(line).entry ?? []) as Array<{ resource?: { resourceType?: string; identifier?: Array<{ system?: string; value?: string }>; period?: { start?: string } } }>) {
        const r = e.resource;
        if (r?.resourceType !== "Encounter" || !r.period?.start) continue;
        const id = r.identifier?.find((i) => i.system === "urn:docplanner:episode")?.value;
        // O FHIR da Doctoralia marca "Z", mas o horário é o do relógio da consulta (bate com o CSV de consultas, em Brasília).
        if (id) out.set(id, r.period.start.replace(/(\.\d+)?Z$/, "-03:00"));
      }
    }
  }
  return out;
}

function firstAt(pid: string, appts: { patient_source_id: string; starts_at: string }[], notes: { patient_source_id: string; at: string }[]): string | null {
  const all = [...appts.filter((a) => a.patient_source_id === pid).map((a) => a.starts_at), ...notes.filter((n) => n.patient_source_id === pid).map((n) => n.at)];
  return all.length ? all.sort()[0] : null;
}

function noteAt(notes: { source_id: string; at: string }[], episode: string): string {
  return notes.find((n) => n.source_id === episode)?.at ?? new Date(Date.now() - 60_000).toISOString();
}

async function serviceKey(): Promise<string> {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/api-keys?reveal=true`, { headers: { Authorization: `Bearer ${token()}`, "User-Agent": "c2570-doctoralia-import" } });
  if (!res.ok) throw new Error(`api-keys ${res.status}`);
  const keys = (await res.json()) as Array<{ name: string; api_key: string }>;
  const k = keys.find((x) => x.name === "service_role")?.api_key;
  if (!k) throw new Error("chave de serviço não encontrada");
  return k;
}

async function undo(ctx: Ctx) {
  console.log(`\n== DESFAZER ${APPLY ? "" : "(ensaio: nada é apagado; use --apply)"} ==`);
  const run = str("run");
  const c = await sql<Array<{ kind: string; created: boolean; n: number }>>(`select kind, created, count(*)::int as n from public.doctoralia_import_items where clinic_id = ${lit(clinic)} ${run ? `and run_id = ${lit(run)}` : ""} group by 1, 2 order by 1, 2`);
  console.log(`Registrado pela importação: ${JSON.stringify(c)}`);
  if (!APPLY) return;
  const r = await rpc<{ storage_paths: string[]; kept: unknown[] }>(ctx.actorAuth, "doctoralia_import_undo", lit(clinic), run ? lit(run) : "null");
  const paths = r.storage_paths;
  if (paths.length) {
    const key = await serviceKey();
    const del = await fetch(`https://${PROJECT}.supabase.co/storage/v1/object/${BUCKET}`, {
      method: "DELETE", headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: paths }),
    });
    console.log(`arquivos removidos do storage: ${del.ok ? paths.length : `FALHOU ${del.status}`}`);
  }
  console.log(JSON.stringify({ ...r, storage_paths: undefined }));
}

main().catch((e) => { console.error(`ERRO: ${String(e.message ?? e).slice(0, 600)}`); process.exit(1); });
