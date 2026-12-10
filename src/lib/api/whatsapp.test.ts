import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: m.rpc, functions: { invoke: m.invoke } } }));

import * as api from "./whatsapp";

beforeEach(() => { m.rpc.mockReset(); m.invoke.mockReset(); });

describe("api do WhatsApp", () => {
  it("leituras e ações usam as RPCs certas com os argumentos certos", async () => {
    m.rpc.mockResolvedValue({ data: [], error: null });
    await api.listWaLeads("c1", { search: " maria ", stage: "novo", assigned: "me", limit: 20, offset: 40 });
    expect(m.rpc).toHaveBeenLastCalledWith("wa_list_leads", { p_clinic: "c1", p_search: "maria", p_stage: "novo", p_assigned: "me", p_limit: 20, p_offset: 40 });
    await api.listWaLeads("c1");
    expect(m.rpc).toHaveBeenLastCalledWith("wa_list_leads", { p_clinic: "c1", p_search: null, p_stage: null, p_assigned: null, p_limit: 60, p_offset: 0 });
    await api.setWaStage("l1", "perdido", "Valor");
    expect(m.rpc).toHaveBeenLastCalledWith("wa_set_stage", { p_lead: "l1", p_stage: "perdido", p_reason: "Valor" });
    await api.assignWaLead("l1", null);
    expect(m.rpc).toHaveBeenLastCalledWith("wa_assign", { p_lead: "l1", p_professional: null });
    await api.linkWaPatient("l1", "pt1");
    expect(m.rpc).toHaveBeenLastCalledWith("wa_link_patient", { p_lead: "l1", p_patient: "pt1" });
    await api.addWaNote("l1", "oi");
    expect(m.rpc).toHaveBeenLastCalledWith("wa_add_note", { p_lead: "l1", p_body: "oi" });
  });
  it("salvar a conexão manda os 4 campos pela RPC (nunca pela tabela) e sem eco de segredo", async () => {
    m.rpc.mockResolvedValue({ data: { app_secret_last4: "wxyz" }, error: null });
    await api.saveWaConnection({ clinicId: "c1", phoneNumberId: "1", wabaId: "2", appSecret: "S", accessToken: "T" });
    expect(m.rpc).toHaveBeenCalledWith("wa_save_connection", { p_clinic: "c1", p_phone_number_id: "1", p_waba_id: "2", p_app_secret: "S", p_access_token: "T" });
  });
  it("erro do banco vira WaError com o motivo estável (hint)", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "WA_PLAN_REQUIRED", hint: "WA_PLAN_REQUIRED" } });
    await expect(api.getWaAccess("c1")).rejects.toMatchObject({ name: "WaError", code: "WA_PLAN_REQUIRED" });
  });
  it("envio vai pela função com request_id (idempotência) e lê o motivo do corpo do erro", async () => {
    m.invoke.mockResolvedValue({ data: { parts: 1, duplicate: false, results: [] }, error: null });
    await api.sendWaText({ clinicId: "c1", leadId: "l1", requestId: "r1", text: "oi" });
    expect(m.invoke).toHaveBeenLastCalledWith("whatsapp-admin", { body: { action: "send", kind: "text", clinic_id: "c1", lead_id: "l1", request_id: "r1", text: "oi" } });
    await api.sendWaTemplate({ clinicId: "c1", leadId: "l1", requestId: "r2", name: "t", language: "pt_BR", values: { nome: "Ana" } });
    expect(m.invoke.mock.calls.at(-1)?.[1].body).toMatchObject({ kind: "template", template: { name: "t", language: "pt_BR", values: { nome: "Ana" } } });
    m.invoke.mockResolvedValue({ data: null, error: { context: new Response(JSON.stringify({ error: "WA_WINDOW_CLOSED" }), { status: 409 }) } });
    await expect(api.sendWaText({ clinicId: "c1", leadId: "l1", requestId: "r3", text: "x" })).rejects.toMatchObject({ code: "WA_WINDOW_CLOSED" });
  });
});
