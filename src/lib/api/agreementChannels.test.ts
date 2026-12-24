// Quadro #3428 C11: cascata de canais, texto sem dado clínico e a clínica com o e-mail desligado.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: h.rpc } }));
vi.mock("@/lib/api/clinical", () => ({ invokeFn: h.invoke }));

import { deliveryText, sendAgreementsByChannels } from "./agreementChannels";
import { noticeText, planChannels, type ChannelFacts } from "../../../supabase/functions/_shared/comms/channels";

const none: ChannelFacts = { has_app: false, has_phone: true, has_email: true, accepts_email: true, email_enabled: false, whatsapp_connected: false, whatsapp_allowed: true };
const SECRET = "Tomar metformina 500 mg";

describe("escolha do canal", () => {
  it.each([
    ["usa o app", { has_app: true, whatsapp_connected: true, email_enabled: true }, "app"],
    ["sem app, WhatsApp conectado", { whatsapp_connected: true, email_enabled: true }, "whatsapp"],
    ["sem app, sem WhatsApp, e-mail ligado", { email_enabled: true }, "email"],
    ["WhatsApp conectado sem telefone", { whatsapp_connected: true, has_phone: false, email_enabled: true }, "email"],
    ["WhatsApp sem permissão", { whatsapp_connected: true, whatsapp_allowed: false, email_enabled: true }, "email"],
    ["clínica com e-mail desligado", {}, null],
    ["paciente não aceita e-mail", { email_enabled: true, accepts_email: false }, null],
    ["sem endereço", { email_enabled: true, has_email: false }, null],
  ])("%s", (_name, over, notice) => {
    expect(planChannels({ ...none, ...over }).notice).toBe(notice);
  });
  it("diz o motivo de cada canal fechado", () => {
    expect(planChannels(none).channels.map((c) => c.reason)).toEqual(["O paciente ainda não usa o app.", "O número de WhatsApp da clínica não está conectado.", "O envio de e-mail está desligado na clínica."]);
  });
  it("o aviso leva só o nome da clínica e o link", () => {
    expect(noticeText("Clínica Teste")).toEqual({ subject: "Aviso da Clínica Teste", body: "Olá! Há uma novidade da Clínica Teste para você no app: https://paciente.vertexa.app.br" });
  });
});

describe("por onde foi", () => {
  const d = { id: "1", ref_id: "s", created_at: "2026-12-23T12:00:00Z", error: null };
  it("diz o canal, o estado e o motivo", () => {
    expect(deliveryText({ ...d, channel: "app", status: "sent" }, false)).toBe("App: salvo; o paciente ainda não usa o app");
    expect(deliveryText({ ...d, channel: "whatsapp", status: "failed", error: "Recusado." }, false)).toBe("WhatsApp: não foi. Recusado.");
    expect(deliveryText({ ...d, channel: "email", status: "simulated" }, false)).toBe("E-mail: simulado, nada saiu");
  });
});

describe("envio em cascata", () => {
  const sent = (next: string | null, email: string | null = null) => ({ send_id: "s", clinic_id: "c", clinic_name: "Clínica Teste", next, email_log_id: email });
  let answers: Record<string, unknown>;
  beforeEach(() => {
    h.rpc.mockReset().mockImplementation(async (fn: string) => ({ data: answers[fn], error: null }));
    h.invoke.mockReset().mockResolvedValue({});
    answers = { clinical_agreement_whatsapp_lead: { lead_id: "l", window_open: false }, clinical_agreement_whatsapp_result: { email_log_id: null } };
  });
  it.each(["app", null])("canal %s: nenhuma função externa é chamada", async (next) => {
    answers.clinical_send_agreements_channels = sent(next);
    await (await sendAgreementsByChannels("e", SECRET)).notice;
    expect(h.invoke).not.toHaveBeenCalled();
  });
  it("confirma o que foi salvo sem esperar o aviso sair", async () => {
    answers.clinical_send_agreements_channels = sent("email", "log1");
    let done: (v: unknown) => void = () => undefined;
    h.invoke.mockImplementationOnce(() => new Promise((r) => { done = r; }));
    const { notice } = await sendAgreementsByChannels("e", SECRET);   // resolve com o e-mail ainda em andamento
    done({ status: "sent" });
    await notice;
  });
  it("e-mail: chama a função só com o registro, sem o texto dos combinados", async () => {
    answers.clinical_send_agreements_channels = sent("email", "log1");
    await (await sendAgreementsByChannels("e", SECRET)).notice;
    expect(h.invoke.mock.calls).toEqual([["comm-email", { log_id: "log1" }]]);
  });
  it.each([false, true])("WhatsApp (janela aberta: %s): sem dado clínico e com o envio como chave", async (open) => {
    answers.clinical_send_agreements_channels = sent("whatsapp");
    answers.clinical_agreement_whatsapp_lead = { lead_id: "l", window_open: open };
    await (await sendAgreementsByChannels("e", SECRET)).notice;
    const [fn, body] = h.invoke.mock.calls[0];
    expect([fn, body.request_id, body.kind]).toEqual(["whatsapp-admin", "s", open ? "text" : "template"]);
    expect(JSON.stringify(body)).not.toContain("metformina");
    expect(JSON.stringify(body)).toContain("https://paciente.vertexa.app.br");
    expect(h.invoke).toHaveBeenCalledTimes(1);
  });
  it("WhatsApp recusado: registra o motivo e segue para o e-mail que o banco liberar", async () => {
    answers.clinical_send_agreements_channels = sent("whatsapp");
    answers.clinical_agreement_whatsapp_result = { email_log_id: "log2" };
    h.invoke.mockRejectedValueOnce(new Error("WA_TEMPLATE_NOT_APPROVED"));
    await (await sendAgreementsByChannels("e", SECRET)).notice;
    expect(h.rpc).toHaveBeenCalledWith("clinical_agreement_whatsapp_result", { p_send: "s", p_reason: expect.stringContaining("aviso_vertexa") });
    expect(h.invoke.mock.calls[1]).toEqual(["comm-email", { log_id: "log2" }]);
  });
});

// A regra que vale é a do banco: conferida no texto da migração (nada é rodado no banco aqui).
describe("migração dos canais", () => {
  const sql = readFileSync("supabase/migrations/20261224100100_c3428_e5_canais_combinados.sql", "utf8");
  const email = sql.slice(sql.indexOf("function private.agreement_notice_email"), sql.indexOf("function public.clinical_send_agreements_channels"));
  it("e-mail só com envio ligado e aceite, nunca com o texto dos combinados, e nada liga o envio", () => {
    expect(email).toContain("s.email_enabled");
    expect(email).toContain("pt.accepts_email");
    expect(email).not.toMatch(/p_text|d\.text/);
    expect(sql).not.toMatch(/(update|insert into)\s+public\.clinic_comm_settings/i);
    expect(sql.match(/'email', 'care'/g)).toHaveLength(1);
  });
});
