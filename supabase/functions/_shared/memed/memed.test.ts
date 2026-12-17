// Quadro #2569 — testes da edge function memed-prescriber (Memed simulada por fetch injetado; nenhuma chamada de rede).
import { describe, expect, it, vi } from "vitest";
import { handleMemed, type IngestRow, type MemedDeps } from "./handler";
import { boardAllowed, buildPrescriber, parseBoard, readConfig, resolveEnv, type ProfessionalCtx } from "./prescriber";
import { extractPrescriptionId, mapPrescription } from "./prescription";

const PAT = "11111111-1111-4111-8111-111111111111";
const CLINIC = "22222222-2222-4222-8222-222222222222";
const PRO: ProfessionalCtx = { id: "33333333-3333-4333-8333-333333333333", name: "Ana Souza Lima", email: "ana@clinica.test", type: "doctor", registry_number: "CRM-SP 123456", cpf: "52998224725", birth_date: "1980-02-03", council_uf: null };
const CTX = (pro: Partial<ProfessionalCtx> = {}) => ({
  clinic: { id: CLINIC, name: "Clínica Fictícia" }, professional: { ...PRO, ...pro },
  patient: { id: PAT, name: "Paciente Teste", email: "pac@teste.dev", birth_date: "1990-05-17", sex: "F" },
});
const jres = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const USER_OK = { data: { attributes: { token: "tok-memed-abc", status: "Ativo" } } };

function setup(over: Partial<MemedDeps> & { ctx?: unknown; fetchImpl?: (u: string, i?: RequestInit) => Promise<Response> } = {}) {
  const calls: { url: string; method: string; body?: string }[] = [];
  const fetchImpl = over.fetchImpl ?? (async () => jres(200, USER_OK));
  const fetchFn = vi.fn(async (u: string | URL | Request, i?: RequestInit) => {
    calls.push({ url: String(u), method: i?.method ?? "GET", body: i?.body as string | undefined });
    return fetchImpl(String(u), i);
  });
  const ingested: IngestRow[] = [];
  const uploads: string[] = [];
  const rpc = vi.fn(async (fn: string) => {
    if (fn === "memed_prescriber_context") return { data: over.ctx ?? CTX(), error: null };
    if (fn === "doc_open_session") return { data: { session_id: "sess-1" }, error: null };
    if (fn === "memed_invalidate_prescription") return { data: { found: true, already: false }, error: null };
    if (fn === "doc_get") return { data: { provider: "memed" }, error: null };
    return { data: null, error: { message: "x" } };
  });
  const deps: MemedDeps = {
    config: { apiKey: "KEY-SECRETA-1", secretKey: "SEGREDO-2", env: "homologacao", allowedBoards: null, cnes: null },
    fetch: fetchFn as unknown as typeof fetch,
    rpc: over.rpc ?? rpc,
    ingest: over.ingest ?? (async (row) => { ingested.push(row); return { ok: true, documentId: "doc-1", duplicate: false }; }),
    storage: over.storage ?? { upload: async (p) => { uploads.push(p); return true; }, signedUrl: async (p) => `https://signed.test/${p}` },
    documentPdfPath: over.documentPdfPath ?? (async () => "c/p/1.pdf"),
    documentRow: over.documentRow,
    pdfRetryWaitMs: 0,
    now: () => new Date("2026-12-17T18:00:00Z"),
    ...(over.config ? { config: over.config } : {}),
  };
  const call = (body: unknown, headers: Record<string, string> = { Authorization: "Bearer x" }) =>
    handleMemed(new Request("https://f.test/memed-prescriber", { method: "POST", headers, body: JSON.stringify(body) }), deps);
  return { call, calls, rpc, ingested, uploads, fetchFn, deps };
}

describe("regras puras", () => {
  it("ambiente: sem valor ou valor estranho = homologação; só 'producao' liga produção", () => {
    expect(resolveEnv(undefined)).toBe("homologacao");
    expect(resolveEnv("qualquer")).toBe("homologacao");
    expect(resolveEnv(" Producao ")).toBe("producao");
    expect(readConfig((k) => ({ MEMED_ALLOWED_BOARDS: "crm, crn", MEMED_CNES: "12.345-6" } as Record<string, string>)[k])).toMatchObject({ env: "homologacao", allowedBoards: ["CRM", "CRN"], cnes: "123456", apiKey: undefined });
  });
  it("registro: conselho, número e UF do texto; UF do perfil quando o texto não traz (CRN-3 é região)", () => {
    expect(parseBoard("CRM-SP 123456", "doctor", null)).toEqual({ code: "CRM", number: "123456", uf: "SP" });
    expect(parseBoard("CRM/MG 98.765", null, "SP")).toMatchObject({ code: "CRM", uf: "MG" });
    expect(parseBoard("CRN-3 000001", "nutritionist", "SP")).toEqual({ code: "CRN", number: "000001", uf: "SP" });
    expect(parseBoard("123456", "nutritionist", "rj")).toEqual({ code: "CRN", number: "123456", uf: "RJ" });
    expect(parseBoard("123456", "other", null)).toEqual({ code: null, number: "123456", uf: null });
    expect(parseBoard("CRFa 55 SP", null, null).code).toBe("CRFa");
  });
  it("prescritor completo vira o payload da Memed (nome/sobrenome, CPF só dígitos, data dd/mm/aaaa, external_id = id do profissional)", () => {
    const r = buildPrescriber(PRO);
    expect(r).toEqual({ ok: true, attrs: { external_id: PRO.id, nome: "Ana", sobrenome: "Souza Lima", cpf: "52998224725", email: "ana@clinica.test", data_nascimento: "03/02/1980", board: { board_code: "CRM", board_number: "123456", board_state: "SP" } } });
  });
  it("dado faltando é listado: CPF, nascimento, UF, número, conselho e sobrenome", () => {
    expect(buildPrescriber({ ...PRO, cpf: null, birth_date: null })).toEqual({ ok: false, missing: ["cpf", "birth_date"] });
    expect(buildPrescriber({ ...PRO, type: "other", registry_number: "123", name: "Ana", cpf: "1234" })).toEqual({ ok: false, missing: ["full_name", "cpf", "council", "council_uf"] });
    expect(boardAllowed("CRN", null)).toBe(true);
    expect(boardAllowed("CRN", ["CRM"])).toBe(false);
  });
});

describe("memed-prescriber · token", () => {
  it("prescritor já existe: busca por external_id e devolve só o token (sem cadastrar, sem chave na resposta)", async () => {
    const t = setup();
    const res = await t.call({ action: "token", patient_id: PAT });
    const out = await res.json();
    expect(res.status).toBe(200);
    expect(out.token).toBe("tok-memed-abc");
    expect(out.script_url).toContain("integrations.memed.com.br");
    expect(out.env).toBe("homologacao");
    expect(out.patient).toEqual({ idExterno: `vertexa-pac-${PAT}`, nome: "Paciente Teste", email: "pac@teste.dev", data_nascimento: "17/05/1990", sexo: "Feminino" });
    expect(out.workplace).toEqual({ local_name: "Clínica Fictícia" });
    expect(JSON.stringify(out)).not.toMatch(/KEY-SECRETA|SEGREDO|52998224725/);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].method).toBe("GET");
    expect(t.calls[0].url).toContain(`integrations.api.memed.com.br/v1/sinapse-prescricao/usuarios/${PRO.id}?api-key=KEY-SECRETA-1&secret-key=SEGREDO-2`);
  });
  it("prescritor novo: 404 na busca, cadastra com o payload exigido e devolve o token", async () => {
    const t = setup({ fetchImpl: async (_u, i) => (i?.method === "POST" ? jres(201, USER_OK) : jres(404, { errors: [{ detail: "Nenhum usuário encontrado" }] })) });
    const res = await t.call({ action: "token", patient_id: PAT });
    expect(res.status).toBe(200);
    expect((await res.json()).token).toBe("tok-memed-abc");
    expect(t.calls.map((c) => c.method)).toEqual(["GET", "POST"]);
    const sent = JSON.parse(t.calls[1].body!);
    expect(sent.data.type).toBe("usuarios");
    expect(sent.data.attributes).toMatchObject({ external_id: PRO.id, nome: "Ana", sobrenome: "Souza Lima", cpf: "52998224725", data_nascimento: "03/02/1980", board: { board_code: "CRM", board_number: "123456", board_state: "SP" } });
  });
  it("cadastro recusado porque o CPF já existe na Memed com outro id: reaproveita pelo CPF", async () => {
    const t = setup({ fetchImpl: async (u, i) => (i?.method === "POST" ? jres(400, { errors: [{ detail: "CPF já cadastrado" }] }) : u.includes(`/usuarios/${PRO.id}`) ? jres(404, {}) : jres(200, USER_OK)) });
    const res = await t.call({ action: "token", patient_id: PAT });
    expect(res.status).toBe(200);
    expect(t.calls.map((c) => c.method)).toEqual(["GET", "POST", "GET"]);
    expect(t.calls[2].url).toContain("/usuarios/52998224725?");
  });
  it("chave inválida (401 da Memed): 502 memed_chave_invalida", async () => {
    const t = setup({ fetchImpl: async () => jres(401, { errors: [{ detail: "api-key inválida" }] }) });
    const res = await t.call({ action: "token", patient_id: PAT });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe("memed_chave_invalida");
  });
  it("Memed fora do ar (rede ou 5xx): 502 memed_indisponivel", async () => {
    const t = setup({ fetchImpl: async () => { throw new Error("boom"); } });
    expect((await (await t.call({ action: "token", patient_id: PAT })).json()).error).toBe("memed_indisponivel");
    const t2 = setup({ fetchImpl: async () => jres(503, {}) });
    expect((await (await t2.call({ action: "token", patient_id: PAT })).json()).error).toBe("memed_indisponivel");
  });
  it("Memed recusa o cadastro: 422 com o motivo da Memed", async () => {
    const t = setup({ fetchImpl: async (_u, i) => (i?.method === "POST" ? jres(400, { errors: [{ detail: "Registro profissional não encontrado" }] }) : jres(404, {})) });
    const res = await t.call({ action: "token", patient_id: PAT });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: "memed_recusou", detail: "Registro profissional não encontrado" });
  });
  it("dado do prescritor faltando: 422 perfil_incompleto com a lista e NENHUMA chamada à Memed", async () => {
    const t = setup({ ctx: CTX({ cpf: null, birth_date: null }) });
    const res = await t.call({ action: "token", patient_id: PAT });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "perfil_incompleto", missing: ["cpf", "birth_date"] });
    expect(t.fetchFn).not.toHaveBeenCalled();
  });
  it("UF faltando no registro e no perfil: pede a UF", async () => {
    const t = setup({ ctx: CTX({ registry_number: "123456", council_uf: null }) });
    expect((await (await t.call({ action: "token", patient_id: PAT })).json()).missing).toEqual(["council_uf"]);
  });
  it("sem acesso clínico ao paciente (RPC nega): 403 e nenhuma chamada à Memed", async () => {
    const t = setup({ rpc: async () => ({ data: null, error: { code: "42501", message: "forbidden" } }) });
    const res = await t.call({ action: "token", patient_id: PAT });
    expect(res.status).toBe(403);
    expect(t.fetchFn).not.toHaveBeenCalled();
  });
  it("sem registro do profissional: 422 registro_obrigatorio; Memed desligada na clínica: 409", async () => {
    const r1 = setup({ rpc: async () => ({ data: null, error: { code: "42501", message: "REGISTRY_REQUIRED" } }) });
    expect((await r1.call({ action: "token", patient_id: PAT })).status).toBe(422);
    const r2 = setup({ rpc: async () => ({ data: null, error: { code: "22023", message: "PROVIDER_NOT_MEMED" } }) });
    expect((await r2.call({ action: "token", patient_id: PAT })).status).toBe(409);
  });
  it("sem chaves nos secrets: 503 memed_nao_configurado, sem chamada à Memed", async () => {
    const t = setup({ config: { env: "homologacao", allowedBoards: null, cnes: null } });
    const res = await t.call({ action: "token", patient_id: PAT });
    expect(res.status).toBe(503);
    expect(t.fetchFn).not.toHaveBeenCalled();
  });
  it("conselho fora da lista configurada (MEMED_ALLOWED_BOARDS): 422 conselho_nao_permitido", async () => {
    const t = setup({ config: { apiKey: "k", secretKey: "s", env: "homologacao", allowedBoards: ["CRM"], cnes: null }, ctx: CTX({ type: "nutritionist", registry_number: "CRN-3 000001", council_uf: "SP" }) });
    const res = await t.call({ action: "token", patient_id: PAT });
    expect(await res.json()).toEqual({ error: "conselho_nao_permitido", board: "CRN" });
    expect(t.fetchFn).not.toHaveBeenCalled();
  });
  it("prescritor inativo na Memed: 422; produção usa a API e o script de produção; CNES configurado vai no workplace", async () => {
    const ina = setup({ fetchImpl: async () => jres(200, { data: { attributes: { token: "t", status: "Inativo" } } }) });
    expect((await (await ina.call({ action: "token", patient_id: PAT })).json()).error).toBe("prescritor_inativo");
    const prod = setup({ config: { apiKey: "k", secretKey: "s", env: "producao", allowedBoards: null, cnes: "1234567" } });
    const out = await (await prod.call({ action: "token", patient_id: PAT })).json();
    expect(prod.calls[0].url).toContain("https://api.memed.com.br/v1/");
    expect(out.script_url).toBe("https://partners.memed.com.br/integration.js");
    expect(out.workplace).toEqual({ local_name: "Clínica Fictícia", cnes: "1234567" });
  });
  it("entrada ruim: sem Authorization 401; patient_id inválido 400; ação desconhecida 400; GET 405", async () => {
    const t = setup();
    expect((await t.call({ action: "token", patient_id: PAT }, {})).status).toBe(401);
    expect((await t.call({ action: "token", patient_id: "x" })).status).toBe(400);
    expect((await t.call({ action: "zzz" })).status).toBe(400);
    expect((await handleMemed(new Request("https://f.test", { method: "GET" }), t.deps)).status).toBe(405);
  });
});

const PRINTED = { prescricao: { id: 4455, created_at: "17/12/2026 12:00:00", medicamentos: [{ id: "w6589", nome: "Dipirona sódica 500mg, Comprimido", descricao: "Dipirona sódica 500mg", sanitized_posology: "Tomar 1 comprimido de 6 em 6 horas.", quantidade: 1, unit: "caixa", tipo: "alopático" }] } };

describe("memed-prescriber · register / delete / pdf", () => {
  const pdfFetch = (status = 200) => async (u: string) =>
    u.includes("/url-document/full") ? jres(status, { data: [{ type: "prescricoes", attributes: { link: "https://api.memed.com.br/v1/prescricoes/abc/pdf?ticket=t1", signed: 0 } }], meta: { total: 1 } })
      : u.includes("/pdf?ticket") ? new Response(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52]), { status: 200, headers: { "content-type": "application/pdf" } })
      : jres(200, USER_OK);
  it("prescricaoImpressa: confirma na Memed, baixa e guarda o PDF, abre a sessão e grava o documento da Memed", async () => {
    const t = setup({ fetchImpl: pdfFetch() });
    const res = await t.call({ action: "register", patient_id: PAT, prescription: PRINTED });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ document_id: "doc-1", duplicate: false, doc_type: "receita", pdf: true });
    expect(t.uploads).toEqual([`${CLINIC}/${PAT}/4455.pdf`]);
    expect(t.rpc).toHaveBeenCalledWith("doc_open_session", { p_clinic: CLINIC, p_patient: PAT, p_type: "receita", p_encounter: null, p_appointment: null });
    expect(t.ingested[0]).toMatchObject({ sessionId: "sess-1", externalId: "4455", title: "Receita Memed nº 4455", pdfPath: `${CLINIC}/${PAT}/4455.pdf`, signedAt: "2026-12-17T15:00:00.000Z" });
    expect(t.ingested[0].items).toEqual([{ name: "Dipirona sódica 500mg, Comprimido", dose: "Dipirona sódica 500mg", posology: "Tomar 1 comprimido de 6 em 6 horas.", quantity: "1 caixa" }]);
  });
  it("prescrição que a Memed não reconhece para esse prescritor (404/403): 422 e nada é gravado", async () => {
    const t = setup({ fetchImpl: pdfFetch(404) });
    const res = await t.call({ action: "register", patient_id: PAT, prescription: PRINTED });
    expect((await res.json()).error).toBe("prescricao_nao_confirmada");
    expect(t.ingested).toHaveLength(0);
    expect(t.rpc).not.toHaveBeenCalledWith("doc_open_session", expect.anything());
  });
  it("Memed sem resposta na confirmação ou PDF indisponível: grava o documento mesmo assim, sem PDF", async () => {
    const t = setup({ fetchImpl: async (u) => (u.includes("/url-document/full") ? jres(500, {}) : jres(200, USER_OK)) });
    const res = await t.call({ action: "register", patient_id: PAT, prescription: PRINTED });
    expect(await res.json()).toMatchObject({ document_id: "doc-1", pdf: false });
    expect(t.ingested[0].pdfPath).toBeNull();
  });
  it("link do PDF em outro endereço (armazenamento da Memed): só guarda se o conteúdo for PDF de verdade", async () => {
    const pdf = new Uint8Array([37, 80, 68, 70, 45, 49]);
    const ok = setup({ fetchImpl: async (u) => (u.includes("/url-document/full") ? jres(200, { data: { attributes: { link: "https://s3.test/x.pdf" } } }) : u.includes("s3.test") ? new Response(pdf, { status: 200, headers: { "content-type": "binary/octet-stream" } }) : jres(200, USER_OK)) });
    expect(await (await ok.call({ action: "register", patient_id: PAT, prescription: PRINTED })).json()).toMatchObject({ pdf: true });
    const html = setup({ fetchImpl: async (u) => (u.includes("/url-document/full") ? jres(200, { data: { attributes: { link: "https://s3.test/x.pdf" } } }) : u.includes("s3.test") ? new Response("<html>", { status: 200 }) : jres(200, USER_OK)) });
    expect(await (await html.call({ action: "register", patient_id: PAT, prescription: PRINTED })).json()).toMatchObject({ pdf: false });
    const http = setup({ fetchImpl: async (u) => (u.includes("/url-document/full") ? jres(200, { data: { attributes: { link: "http://s3.test/x.pdf" } } }) : jres(200, USER_OK)) });
    await http.call({ action: "register", patient_id: PAT, prescription: PRINTED });
    expect(http.calls.some((c) => c.url.startsWith("http://"))).toBe(false);
  });
  it("PDF ainda sendo gerado na emissão: tenta de novo e guarda quando fica pronto", async () => {
    let n = 0;
    const t = setup({ fetchImpl: async (u) => (u.includes("/url-document/full") ? (++n < 2 ? jres(200, { data: { attributes: {} } }) : jres(200, { data: { attributes: { link: "https://api.memed.com.br/v1/prescricoes/abc/pdf?ticket=t1" } } })) : pdfFetch()(u)) });
    expect(await (await t.call({ action: "register", patient_id: PAT, prescription: PRINTED })).json()).toMatchObject({ pdf: true });
    expect(n).toBe(2);
  });
  it("pdf sem arquivo guardado: busca na Memed na hora, guarda no caminho do documento e devolve o link", async () => {
    const id = "44444444-4444-4444-8444-444444444444";
    const saved = new Set<string>();
    const t = setup({ fetchImpl: pdfFetch(), documentPdfPath: async () => null, documentRow: async () => ({ clinicId: CLINIC, patientId: PAT, externalId: "4455" }),
      storage: { upload: async (p) => { saved.add(p); return true; }, signedUrl: async (p) => (saved.has(p) ? `https://signed.test/${p}` : null) } });
    expect(await (await t.call({ action: "pdf", document_id: id })).json()).toEqual({ url: `https://signed.test/${CLINIC}/${PAT}/4455.pdf` });
    const gone = setup({ fetchImpl: pdfFetch(404), documentPdfPath: async () => null, documentRow: async () => ({ clinicId: CLINIC, patientId: PAT, externalId: "4455" }), storage: { upload: async () => true, signedUrl: async () => null } });
    expect((await gone.call({ action: "pdf", document_id: id })).status).toBe(404);
  });
  it("impressa duas vezes (mesmo id): o banco devolve duplicate=true", async () => {
    const t = setup({ fetchImpl: pdfFetch(), ingest: async () => ({ ok: true, documentId: "doc-1", duplicate: true }) });
    expect((await (await t.call({ action: "register", patient_id: PAT, prescription: PRINTED })).json()).duplicate).toBe(true);
  });
  it("sem id na prescrição: 400; perfil incompleto: 422 sem chamar a Memed; sem acesso: 403", async () => {
    expect((await setup().call({ action: "register", patient_id: PAT, prescription: { prescricao: {} } })).status).toBe(400);
    const inc = setup({ ctx: CTX({ cpf: null }) });
    expect((await inc.call({ action: "register", patient_id: PAT, prescription: PRINTED })).status).toBe(422);
    expect(inc.fetchFn).not.toHaveBeenCalled();
    const no = setup({ rpc: async () => ({ data: null, error: { code: "42501", message: "forbidden" } }) });
    expect((await no.call({ action: "register", patient_id: PAT, prescription: PRINTED })).status).toBe(403);
  });
  it("prescricaoExcluida: invalida o documento pelo id externo (número ou texto)", async () => {
    const t = setup();
    const res = await t.call({ action: "delete", prescription_id: 4455 });
    expect(await res.json()).toEqual({ found: true, already: false });
    expect(t.rpc).toHaveBeenCalledWith("memed_invalidate_prescription", { p_external_id: "4455", p_reason: "Prescrição excluída na Memed" });
    expect((await t.call({ action: "delete", prescription_id: "../x" })).status).toBe(400);
    expect(t.fetchFn).not.toHaveBeenCalled();
  });
  it("pdf: devolve link assinado curto só para documento da Memed com acesso; sem PDF 404", async () => {
    const t = setup();
    const id = "44444444-4444-4444-8444-444444444444";
    expect(await (await t.call({ action: "pdf", document_id: id })).json()).toEqual({ url: "https://signed.test/c/p/1.pdf" });
    expect((await setup({ documentPdfPath: async () => null }).call({ action: "pdf", document_id: id })).status).toBe(404);
    expect((await setup({ rpc: async () => ({ data: null, error: { code: "42501", message: "forbidden" } }) }).call({ action: "pdf", document_id: id })).status).toBe(403);
  });
});

describe("prescrição → documento", () => {
  const now = new Date("2026-12-17T18:00:00Z");
  it("id: número ou texto simples; lixo recusado", () => {
    expect(extractPrescriptionId({ prescricao: { id: 12 } })).toBe("12");
    expect(extractPrescriptionId({ id: "ab-1" })).toBe("ab-1");
    expect(extractPrescriptionId({ prescricao: { id: "a/b" } })).toBeNull();
    expect(extractPrescriptionId(null)).toBeNull();
  });
  it("tipo do documento: medicamento→receita; só exame→exames; custom atestado→atestado; outro custom→relatorio", () => {
    const m = (tipo: string, extra: object = {}) => mapPrescription({ prescricao: { id: 1, medicamentos: [{ nome: "X", tipo, ...extra }] } }, now)!;
    expect(m("alopático").docType).toBe("receita");
    const ex = m("exame");
    expect(ex.docType).toBe("exames");
    expect(ex.items).toEqual([{ name: "X", dose: "", posology: "", quantity: "" }]);
    const at = m("custom", { custom_categoria: "atestado", posologia: "<p>Atesto repouso.</p>" });
    expect(at).toMatchObject({ docType: "atestado", items: [] });
    expect(at.content).toContain("X: Atesto repouso.");
    expect(m("custom", { custom_categoria: "relatorio" }).docType).toBe("relatorio");
    expect(mapPrescription({ prescricao: { id: 1 } }, now)!.docType).toBe("relatorio");
  });
  it("campos que a regra do banco exige em receita nunca ficam vazios; data da Memed vira horário de Brasília", () => {
    const r = mapPrescription({ prescricao: { id: 7, prescriptionDateOriginal: "2026-12-17 09:30:00", medicamentos: [{ nome: "Y", tipo: "white-label" }] } }, now)!;
    expect(r.items[0]).toEqual({ name: "Y", dose: "—", posology: "—", quantity: "—" });
    expect(r.signedAt).toBe("2026-12-17T12:30:00.000Z");
    expect(mapPrescription({ prescricao: { id: 7 } }, now)!.signedAt).toBe(now.toISOString());
  });
});
