import { describe, expect, it, vi } from "vitest";
import { drainAutoEmails, handleCommEmail, isServiceCaller, type Claim, type HandlerDeps } from "./handler";
import { resolveMode, resolveSender, sendEmail, type ClinicSender, type EmailConfig, type FetchLike } from "./email";

const clinic: ClinicSender = { enabled: true, fromName: "Clínica Aurora", fromAddress: "avisos@aurora.test", replyTo: "contato@aurora.test", clinicName: "Clínica Aurora" };
const cfg: EmailConfig = { apiKey: "re_chave_falsa", defaultFromAddress: null };
const mail = { to: "ana@exemplo.test", subject: "Lembrete da Clínica Aurora", text: "Olá, Ana!" };
const okFetch = () => vi.fn<FetchLike>(async () => ({ ok: true, status: 200, json: async () => ({ id: "re_123" }) }));

describe("adaptador de e-mail — modo simulado", () => {
  it("sem chave: simulado, sem chamar a rede", async () => {
    const f = okFetch();
    const r = await sendEmail({ ...cfg, apiKey: null }, clinic, mail, f);
    expect(r).toMatchObject({ mode: "simulated", status: "simulated", reason: "no_key" });
    expect(f).not.toHaveBeenCalled();
  });
  it("chave só com espaços conta como ausente", () => {
    expect(resolveMode({ ...cfg, apiKey: "   " }, clinic)).toEqual({ mode: "simulated", reason: "no_key" });
  });
  it("sem remetente (nem da clínica nem de reserva): simulado", async () => {
    const f = okFetch();
    const r = await sendEmail(cfg, { ...clinic, fromAddress: null }, mail, f);
    expect(r).toMatchObject({ mode: "simulated", reason: "no_sender" });
    expect(f).not.toHaveBeenCalled();
  });
  it("clínica não ligou o envio: simulado mesmo com chave e remetente", async () => {
    const f = okFetch();
    const r = await sendEmail(cfg, { ...clinic, enabled: false }, mail, f);
    expect(r).toMatchObject({ mode: "simulated", reason: "disabled" });
    expect(f).not.toHaveBeenCalled();
  });
});

describe("adaptador de e-mail — envio real com fetch falso", () => {
  it("chama o Resend com Bearer, remetente 'Nome <endereço>', reply_to e texto", async () => {
    const f = okFetch();
    const r = await sendEmail(cfg, clinic, mail, f);
    expect(r).toEqual({ mode: "real", status: "sent", providerId: "re_123", error: null });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers.Authorization).toBe("Bearer re_chave_falsa");
    expect(JSON.parse(init.body)).toEqual({ from: "Clínica Aurora <avisos@aurora.test>", to: ["ana@exemplo.test"], subject: mail.subject, text: mail.text, reply_to: "contato@aurora.test" });
  });
  it("usa o endereço de reserva quando a clínica não definiu o dela", async () => {
    const f = okFetch();
    await sendEmail({ ...cfg, defaultFromAddress: "padrao@vertexa.test" }, { ...clinic, fromAddress: null, replyTo: null }, mail, f);
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(body.from).toBe("Clínica Aurora <padrao@vertexa.test>");
    expect(body.reply_to).toBeUndefined();
  });
  it("remetente da clínica ganha do de reserva e o nome não injeta cabeçalho", () => {
    const s = resolveSender({ ...cfg, defaultFromAddress: "padrao@vertexa.test" }, { ...clinic, fromName: 'Aurora"\r\nBcc: x@y.z <evil>' });
    expect(s?.address).toBe("avisos@aurora.test");
    expect(s?.header).not.toMatch(/[\r\n"<>].*</);
    expect(s?.header.split("<").length).toBe(2);
  });
  it("erro do Resend vira 'falhou' com o motivo, sem a chave", async () => {
    const f = vi.fn<FetchLike>(async () => ({ ok: false, status: 422, json: async () => ({ message: "domain not verified" }) }));
    const r = await sendEmail(cfg, clinic, mail, f);
    expect(r).toMatchObject({ mode: "real", status: "failed", error: "Resend 422: domain not verified" });
    expect(JSON.stringify(r)).not.toContain("re_chave_falsa");
  });
  it("falha de rede vira 'falhou' sem vazar detalhes", async () => {
    const f = vi.fn<FetchLike>(async () => { throw new Error("getaddrinfo ENOTFOUND api.resend.com key=re_chave_falsa"); });
    const r = await sendEmail(cfg, clinic, mail, f);
    expect(r).toMatchObject({ status: "failed", error: "Não foi possível falar com o serviço de e-mail." });
    expect(JSON.stringify(r)).not.toContain("re_chave_falsa");
  });
  it("endereço do paciente inválido não chega à rede", async () => {
    const f = okFetch();
    const r = await sendEmail(cfg, clinic, { ...mail, to: "sem-arroba" }, f);
    expect(r).toMatchObject({ status: "failed" });
    expect(f).not.toHaveBeenCalled();
  });
});

const claim: Claim = { id: "11111111-1111-4111-8111-111111111111", to: "ana@exemplo.test", subject: "S", body: "B", clinic_name: "Clínica Aurora", email_enabled: true, from_name: null, from_address: "avisos@aurora.test", reply_to: null };
function deps(over: Partial<HandlerDeps> = {}, f: FetchLike = okFetch()): HandlerDeps & { finish: ReturnType<typeof vi.fn> } {
  const finish = vi.fn(async () => true);
  return { cfg, fetchImpl: f, claim: async () => claim, finish, settings: async () => ({ email_enabled: true, from_name: null, from_address: "avisos@aurora.test", reply_to: null, clinic_name: "Clínica Aurora" }), ...over } as never;
}

describe("função comm-email (handler)", () => {
  it("modo simulado grava 'simulated' e não toca a rede", async () => {
    const f = okFetch();
    const d = deps({ cfg: { apiKey: null, defaultFromAddress: null } }, f);
    const r = await handleCommEmail({ log_id: claim.id }, d);
    expect(r).toEqual({ status: 200, body: { mode: "simulated", status: "simulated", reason: "no_key" } });
    expect(d.finish).toHaveBeenCalledWith(claim.id, "simulated", null, null);
    expect(f).not.toHaveBeenCalled();
  });
  it("modo real grava 'sent' com o id do provedor", async () => {
    const d = deps();
    const r = await handleCommEmail({ log_id: claim.id }, d);
    expect(r.body).toMatchObject({ mode: "real", status: "sent" });
    expect(d.finish).toHaveBeenCalledWith(claim.id, "sent", "re_123", null);
  });
  it("falha do provedor grava 'failed' (e a tela pode reenviar)", async () => {
    const f = vi.fn<FetchLike>(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    const d = deps({}, f);
    const r = await handleCommEmail({ log_id: claim.id }, d);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: "failed" });
    expect(d.finish).toHaveBeenCalledWith(claim.id, "failed", null, "Resend 500: HTTP 500");
  });
  it("recusas do banco viram HTTP certo e nada é enviado", async () => {
    for (const [code, http] of [["42501", 403], ["P0002", 404], ["55000", 409], ["22023", 422]] as const) {
      const f = okFetch();
      const d = deps({ claim: async () => { throw Object.assign(new Error("x"), { code }); } }, f);
      expect((await handleCommEmail({ log_id: claim.id }, d)).status).toBe(http);
      expect(f).not.toHaveBeenCalled();
      expect(d.finish).not.toHaveBeenCalled();
    }
  });
  it("entrada inválida", async () => {
    expect((await handleCommEmail({ log_id: "x" }, deps())).status).toBe(400);
    expect((await handleCommEmail(null, deps())).status).toBe(400);
    expect((await handleCommEmail({ action: "status", clinic_id: "x" }, deps())).status).toBe(400);
  });
  it("status: informa simulado e o motivo para a tela avisar", async () => {
    const r = await handleCommEmail({ action: "status", clinic_id: claim.id }, deps({ cfg: { apiKey: null, defaultFromAddress: null } }));
    expect(r).toEqual({ status: 200, body: { mode: "simulated", reason: "no_key" } });
    expect((await handleCommEmail({ action: "status", clinic_id: claim.id }, deps())).body).toEqual({ mode: "real" });
  });
  it("não conseguiu gravar o resultado: avisa (502) em vez de dizer que deu certo", async () => {
    const d = deps({ finish: async () => false });
    expect((await handleCommEmail({ log_id: claim.id }, d)).status).toBe(502);
  });
});

describe("e-mails automáticos pendentes (ação drain, só chave de serviço)", () => {
  const mk = (id: string, o: Partial<Claim> = {}): Claim => ({ ...claim, id, to: `${id}@exemplo.test`, ...o });
  it("só a chave de serviço pode chamar", () => {
    expect(isServiceCaller("Bearer chave-secreta", "chave-secreta")).toBe(true);
    expect(isServiceCaller("bearer chave-secreta", "chave-secreta")).toBe(true);
    expect(isServiceCaller("Bearer outra", "chave-secreta")).toBe(false);
    expect(isServiceCaller("Bearer chave-secreta", "")).toBe(false);
    expect(isServiceCaller(null, "chave-secreta")).toBe(false);
  });
  it("sem chave do Resend: tudo simulado e nada vai à rede", async () => {
    const f = okFetch();
    const finish = vi.fn(async () => true);
    const r = await drainAutoEmails({ cfg: { apiKey: null, defaultFromAddress: null }, fetchImpl: f, pending: async () => [mk("a"), mk("b")], finish }, 20);
    expect(r).toEqual({ processed: 2, sent: 0, simulated: 2, failed: 0 });
    expect(finish).toHaveBeenCalledWith("a", "simulated", null, null);
    expect(f).not.toHaveBeenCalled();
  });
  it("com chave, remetente e clínica ligada: envia; falha do provedor vira failed; clínica desligada fica simulada", async () => {
    const f = vi.fn<FetchLike>()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ id: "re_9" }) })
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) });
    const finish = vi.fn(async () => true);
    const r = await drainAutoEmails({ cfg, fetchImpl: f, pending: async () => [mk("a"), mk("b"), mk("c", { email_enabled: false })], finish }, 20);
    expect(r).toEqual({ processed: 3, sent: 1, simulated: 1, failed: 1 });
    expect(finish).toHaveBeenCalledWith("a", "sent", "re_9", null);
    expect(finish).toHaveBeenCalledWith("c", "simulated", null, null);
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("não conseguir gravar o resultado de um não derruba os outros", async () => {
    const finish = vi.fn(async (id: string) => id !== "a");
    const r = await drainAutoEmails({ cfg: { apiKey: null, defaultFromAddress: null }, fetchImpl: okFetch(), pending: async () => [mk("a"), mk("b")], finish }, 20);
    expect(r.processed).toBe(2);
    expect(finish).toHaveBeenCalledTimes(2);
  });
});

describe("envio sem repetição (Quadro #2660)", () => {
  it("a tela e a rotina mandam a mesma chave de repetição para o mesmo registro", async () => {
    const f = vi.fn<FetchLike>(async () => ({ ok: true, status: 200, json: async () => ({ id: "x" }) }));
    await handleCommEmail({ log_id: claim.id }, deps({}, f));
    await drainAutoEmails({ cfg, fetchImpl: f, pending: async () => [claim], finish: async () => true });
    expect(f.mock.calls.map(([, i]) => i.headers["Idempotency-Key"])).toEqual([`comm-${claim.id}`, `comm-${claim.id}`]);
  });
  it("sem identificador não manda o cabeçalho", async () => {
    const f = okFetch();
    await sendEmail(cfg, clinic, mail, f);
    expect(f.mock.calls[0][1].headers).not.toHaveProperty("Idempotency-Key");
  });
});
