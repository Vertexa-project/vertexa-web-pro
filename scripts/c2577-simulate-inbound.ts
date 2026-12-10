// Simulador de mensagem recebida do WhatsApp (Quadro #2577). Assina o POST com o App Secret de TESTE e manda ao webhook, como a Meta faria.
//
// 1) Contra um webhook publicado (clínica de teste, App Secret de teste gravado só para o ensaio):
//    deno run --allow-net --allow-env scripts/c2577-simulate-inbound.ts --url https://<projeto>.supabase.co/functions/v1/whatsapp-webhook \
//      --phone-number-id <ID de teste> --app-secret "$WA_TEST_APP_SECRET" [--from 5500900000001] [--name "Fulana Teste"] [--text "Oi"] \
//      [--type image|audio|document] [--status delivered|read|sent|failed --wamid wamid.X] [--bad-signature] [--replay] [--verify-token T]
//    Telefone de teste SÓ com DDD 00 (5500900000xxx): nunca um número que possa ser de gente de verdade.
//
// 2) Local, de ponta a ponta contra um Postgres descartável (migration aplicada), sem Supabase: scripts/c2577-simulate-local.sh
//    (usa --local --db "host=… port=… dbname=… user=…": sobe o handler real do webhook, liga ao banco por psql e roda o roteiro inteiro).
import { handleWebhook, type IngestResult } from "../supabase/functions/_shared/whatsapp/webhook.ts";
import { hmacSha256Hex } from "../supabase/functions/_shared/whatsapp/signature.ts";

const a = new Map<string, string>();
const flags = new Set<string>();
for (let i = 0; i < Deno.args.length; i++) {
  const k = Deno.args[i];
  if (!k.startsWith("--")) continue;
  const v = Deno.args[i + 1];
  if (v !== undefined && !v.startsWith("--")) { a.set(k.slice(2), v); i++; } else flags.add(k.slice(2));
}
const arg = (k: string, d = "") => a.get(k) ?? d;

export function buildEvent(o: { phoneNumberId: string; from: string; name: string; text: string; type: string; wamid: string; status?: string }) {
  const ts = String(Math.floor(Date.now() / 1000));
  const base = { messaging_product: "whatsapp", metadata: { display_phone_number: "5500900000000", phone_number_id: o.phoneNumberId } };
  if (o.status) {
    return { object: "whatsapp_business_account", entry: [{ id: "WABA_TESTE", changes: [{ field: "messages", value: { ...base,
      statuses: [{ id: o.wamid, status: o.status, timestamp: ts, recipient_id: o.from, ...(o.status === "failed" ? { errors: [{ code: 131026, title: "Message undeliverable" }] } : {}) }] } }] }] };
  }
  const msg: Record<string, unknown> = { from: o.from, id: o.wamid, timestamp: ts, type: o.type };
  if (o.type === "text") msg.text = { body: o.text };
  else if (o.type === "image") msg.image = { id: "900000000000001", mime_type: "image/jpeg", caption: o.text };
  else if (o.type === "audio") msg.audio = { id: "900000000000002", mime_type: "audio/ogg; codecs=opus" };
  else if (o.type === "document") msg.document = { id: "900000000000003", mime_type: "application/pdf", filename: "exame.pdf", caption: o.text };
  return { object: "whatsapp_business_account", entry: [{ id: "WABA_TESTE", changes: [{ field: "messages", value: { ...base,
    contacts: [{ wa_id: o.from, profile: { name: o.name } }], messages: [msg] } }] }] };
}

export async function signedPost(url: string, appSecret: string, payload: unknown, badSignature = false) {
  const body = new TextEncoder().encode(JSON.stringify(payload));
  const sig = `sha256=${await hmacSha256Hex(badSignature ? appSecret + "x" : appSecret, body)}`;
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Signature-256": sig }, body });
  return { status: r.status, text: await r.text() };
}

// ───────────────────────── modo local (psql)
async function psql(db: string, sql: string): Promise<string> {
  const p = new Deno.Command("psql", { args: [db, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", sql], stdout: "piped", stderr: "piped" });
  const o = await p.output();
  if (!o.success) throw new Error(new TextDecoder().decode(o.stderr).trim());
  return new TextDecoder().decode(o.stdout).trim();
}
const lit = (v: unknown) => (v === null || v === undefined ? "null" : `'${String(v).replaceAll("'", "''")}'`);
async function rpc(db: string, fn: string, args: unknown[]): Promise<unknown> {
  const out = await psql(db, `select to_jsonb(public.${fn}(${args.map(lit).join(", ")}))`);
  return out ? JSON.parse(out) : null;
}

async function runLocal(db: string) {
  const SECRET = "SimulacaoAppSecret1234567890abcd";
  const PID = "257700000000777";
  const TOKEN = "tokentokentokentokentokentoken0001";
  let fails = 0;
  const check = (name: string, ok: boolean, detail = "") => { if (!ok) fails++; console.log(`${ok ? "ok   " : "FALHA"} ${name}${detail ? " — " + detail : ""}`); };

  const server = Deno.serve({ port: 0, onListen: () => {} }, async (req) => {
    const body = new Uint8Array(await req.arrayBuffer());
    const r = await handleWebhook({ method: req.method, url: req.url, signature: req.headers.get("x-hub-signature-256"), body }, {
      verifyTokenOk: async (t) => (await rpc(db, "wa_server_verify_token_ok", [t])) === true,
      anySecret: async () => (await rpc(db, "wa_server_any_secret", [])) === true,
      resolvePhone: async (pid) => {
        const d = (await rpc(db, "wa_server_resolve_phone", [pid])) as { clinic_id: string; app_secret: string | null; entitled: boolean } | null;
        return d ? { clinicId: d.clinic_id, appSecret: d.app_secret, entitled: d.entitled } : null;
      },
      ingest: async (e) => (await rpc(db, "wa_ingest_inbound", [e.phoneNumberId, e.wamid, e.from, e.profileName, e.type, e.body, e.mediaId, e.mime, e.filename, e.ts.toISOString()])) as IngestResult,
      applyStatus: async (e) => { await rpc(db, "wa_apply_status", [e.phoneNumberId, e.wamid, e.status, e.ts.toISOString(), e.error]); },
    });
    return new Response(r.body, { status: r.status, headers: { "Content-Type": r.contentType } });
  });
  const url = `http://127.0.0.1:${(server.addr as Deno.NetAddr).port}/whatsapp-webhook`;
  const ev = (wamid: string, over: Record<string, unknown> = {}) => buildEvent({ phoneNumberId: PID, from: "5500900000001", name: "Fulana Teste", text: "Oi, quero agendar", type: "text", wamid, ...over } as never);

  // canal fechado (nenhuma clínica com segredo)
  check("POST com o canal fechado (sem App Secret em nenhuma clínica) = 503", (await signedPost(url, SECRET, ev("wamid.SIM0"))).status === 503);
  check("GET com Verify Token errado = 403", (await fetch(`${url}?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=1`)).status === 403);

  // clínica de teste no plano máximo, número e segredos de TESTE (fora do repositório; só neste banco descartável)
  await psql(db, `insert into public.wa_connections (clinic_id, phone_number_id, waba_id, status) select id, ${lit(PID)}, '257700000000888', 'configured' from public.clinics where name = 'Clínica Simulação'`);
  await psql(db, `insert into private.wa_secrets (clinic_id, verify_token, app_secret, access_token) select id, ${lit(TOKEN)}, ${lit(SECRET)}, 'EAAtokendeteste000000000000000' from public.clinics where name = 'Clínica Simulação'`);

  const g = await fetch(`${url}?hub.mode=subscribe&hub.verify_token=${TOKEN}&hub.challenge=98765`);
  check("GET com o Verify Token da clínica devolve o challenge", g.status === 200 && (await g.text()) === "98765");
  check("GET com Verify Token errado segue 403", (await fetch(`${url}?hub.mode=subscribe&hub.verify_token=errado-errado-errado-1&hub.challenge=1`)).status === 403);

  const r1 = await signedPost(url, SECRET, ev("wamid.SIM1"));
  check("POST assinado com o App Secret de teste = 200 e 1 mensagem gravada", r1.status === 200 && JSON.parse(r1.text).messages === 1, r1.text);
  const r2 = await signedPost(url, SECRET, ev("wamid.SIM1"));
  check("mesmo POST de novo (replay) = 200 e NÃO regrava (duplicado)", r2.status === 200 && JSON.parse(r2.text).duplicates === 1 && JSON.parse(r2.text).messages === 0, r2.text);
  check("assinatura errada = 401", (await signedPost(url, SECRET, ev("wamid.SIM2"), true)).status === 401);
  check("número desconhecido = 200 descartado", JSON.parse((await signedPost(url, SECRET, ev("wamid.SIM3", { phoneNumberId: "999000999000999" }))).text).ignored === "unknown_number");
  const img = await signedPost(url, SECRET, ev("wamid.SIM4", { type: "image", text: "foto da receita" }));
  check("foto entra como mídia pendente", JSON.parse(img.text).messages === 1);
  for (const [i, st] of ["sent", "delivered", "read", "delivered"].entries()) await signedPost(url, SECRET, buildEvent({ phoneNumberId: PID, from: "5500900000001", name: "x", text: "", type: "text", wamid: "wamid.OUT1", status: st }));
  check("recibos guardados por wamid sem regredir (read)", (await psql(db, "select status from public.wa_statuses where wamid = 'wamid.OUT1'")) === "read");

  const leads = await psql(db, "select count(*) || '|' || min(stage) || '|' || min(unread_count) || '|' || min(display_name) from public.wa_leads");
  check("1 lead novo, 2 não lidas, nome do perfil", leads === "1|novo|2|Fulana Teste", leads);
  check("2 mensagens gravadas (texto e foto), sem duplicar", (await psql(db, "select count(*) from public.wa_messages")) === "2");
  check("foto com media_state pending e media_id", (await psql(db, "select media_state || '/' || media_id from public.wa_messages where wamid = 'wamid.SIM4'")) === "pending/900000000000001");
  await server.shutdown();
  console.log(fails === 0 ? "\nSIMULAÇÃO LOCAL OK" : `\nSIMULAÇÃO LOCAL COM ${fails} FALHA(S)`);
  Deno.exit(fails === 0 ? 0 : 1);
}

// ───────────────────────── modo normal (webhook publicado)
async function runRemote() {
  const url = arg("url"), pid = arg("phone-number-id"), secret = arg("app-secret") || Deno.env.get("WA_TEST_APP_SECRET") || "";
  if (!url || !pid || !secret) { console.error("uso: --url <webhook> --phone-number-id <id> --app-secret <segredo de teste> (ou WA_TEST_APP_SECRET)"); Deno.exit(2); }
  const from = arg("from", "5500900000001");
  if (!from.startsWith("5500")) { console.error("telefone de teste precisa ter DDD 00 (5500…)"); Deno.exit(2); }
  if (arg("verify-token")) {
    const g = await fetch(`${url}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(arg("verify-token"))}&hub.challenge=424242`);
    console.log("GET verificação:", g.status, await g.text());
  }
  const wamid = arg("wamid", `wamid.SIM${Date.now()}`);
  const payload = buildEvent({ phoneNumberId: pid, from, name: arg("name", "Contato Simulado"), text: arg("text", "Olá, vim pelo Instagram. Quero marcar uma consulta."), type: arg("type", "text"), wamid, status: arg("status") || undefined });
  const r = await signedPost(url, secret, payload, flags.has("bad-signature"));
  console.log(`POST ${arg("status") ? "status " + arg("status") : arg("type", "text")} ${wamid}:`, r.status, r.text);
  if (flags.has("replay")) { const r2 = await signedPost(url, secret, payload); console.log("POST replay:", r2.status, r2.text); }
}

if (import.meta.main) {
  if (flags.has("local")) await runLocal(arg("db")); else await runRemote();
}
