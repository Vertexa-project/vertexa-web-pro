import { describe, expect, it } from "vitest";

import {
  canAttendWhatsapp, dayLabel, formatPhone, leadTitle, mask4, messageStatusLabel, renderTemplatePreview, stageLabel, templateKeys, waErrorMessage, webhookUrl, windowInfo,
  WA_STAGES, WA_TUTORIAL,
} from "./whatsapp";

describe("quem atende", () => {
  it("admin, Gestor e Recepção; Financeiro, Estoque e clínico sem papel não", () => {
    expect(canAttendWhatsapp(true, [])).toBe(true);
    expect(canAttendWhatsapp(false, ["gestor"])).toBe(true);
    expect(canAttendWhatsapp(false, ["recepcao"])).toBe(true);
    expect(canAttendWhatsapp(false, ["financeiro"])).toBe(false);
    expect(canAttendWhatsapp(false, ["estoquista"])).toBe(false);
    expect(canAttendWhatsapp(false, ["financeiro", "estoquista"])).toBe(false);
    expect(canAttendWhatsapp(false, [])).toBe(false);
  });
});

describe("janela de 24 h", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  it("aberta, com o tempo que falta", () => {
    expect(windowInfo("2026-12-10T10:30:00Z", now)).toMatchObject({ open: true, label: "Pode responder por mais 22 h 30 min." });
    expect(windowInfo("2026-12-09T12:30:00Z", now)).toMatchObject({ open: true, label: "Pode responder por mais 30 min." });
  });
  it("fecha em 24 h exatas e sem mensagem da pessoa", () => {
    expect(windowInfo("2026-12-09T12:00:00Z", now).open).toBe(false);
    expect(windowInfo("2026-12-08T00:00:00Z", now).label).toContain("modelo aprovado");
    expect(windowInfo(null, now).open).toBe(false);
  });
});

describe("telefone, títulos e rótulos", () => {
  it("formata celular com e sem o 9 da Meta", () => {
    expect(formatPhone("5541999998888")).toBe("+55 41 99999-8888");
    expect(formatPhone("554199998888")).toBe("+55 41 99999-8888");
    expect(formatPhone("351912345678")).toBe("+351912345678");
    expect(formatPhone("")).toBe("");
  });
  it("título: paciente, nome do perfil ou telefone", () => {
    expect(leadTitle({ display_name: "Maria", patient_name: "Maria Silva", wa_id: "5541999998888" })).toBe("Maria Silva");
    expect(leadTitle({ display_name: "Maria", patient_name: null, wa_id: "5541999998888" })).toBe("Maria");
    expect(leadTitle({ display_name: null, wa_id: "5541999998888" })).toBe("+55 41 99999-8888");
  });
  it("etapas e status de envio", () => {
    expect(WA_STAGES.map((s) => s.label)).toEqual(["Novo", "Em atendimento", "Agendou", "Virou paciente", "Perdido"]);
    expect(stageLabel("virou_paciente")).toBe("Virou paciente");
    expect(messageStatusLabel("read", "out")).toBe("Lida");
    expect(messageStatusLabel("uncertain", "out")).toBe("Envio incerto");
    expect(messageStatusLabel("read", "in")).toBe("");
  });
  it("mascara os segredos (só 4 últimos)", () => {
    expect(mask4("abcd")).toBe("••••••••abcd");
    expect(mask4(null)).toBe("");
  });
});

describe("modelos, erros e webhook", () => {
  it("variáveis e prévia do modelo", () => {
    expect(templateKeys("Olá {{1}}, {{ nome }} e {{1}}")).toEqual(["1", "nome"]);
    expect(renderTemplatePreview("Oi {{nome}} às {{hora}}", { nome: "Ana" })).toBe("Oi Ana às {{hora}}");
  });
  it("todo motivo do banco tem texto em português simples", () => {
    for (const c of ["WA_FORBIDDEN", "WA_ADMIN_ONLY", "WA_PLAN_REQUIRED", "WA_WINDOW_CLOSED", "WA_NOT_CONNECTED", "WA_PHONE_IN_USE", "WA_BAD_APP_SECRET", "WA_LOST_REASON_REQUIRED", "WA_BAD_ASSIGNEE"]) {
      expect(waErrorMessage(c)).not.toContain("WA_");
    }
    expect(waErrorMessage("qualquer")).toBe("Não foi possível concluir. Tente de novo.");
  });
  it("URL do webhook sem barra duplicada", () => {
    expect(webhookUrl("https://abc.supabase.co/")).toBe("https://abc.supabase.co/functions/v1/whatsapp-webhook");
  });
  it("tutorial cobre app, App Secret, token, IDs, webhook e teste", () => {
    const all = WA_TUTORIAL.map((s) => s.title + " " + s.body.join(" ")).join(" ");
    for (const t of ["Empresa", "App Secret", "token permanente", "Phone Number ID", "WABA", "Verify Token", "messages", "Conferir na Meta"]) expect(all).toContain(t);
  });
  it("separador de dia", () => {
    const now = new Date(2026, 11, 10, 12);
    expect(dayLabel(new Date(2026, 11, 10, 8).toISOString(), now)).toBe("Hoje");
    expect(dayLabel(new Date(2026, 11, 9, 20).toISOString(), now)).toBe("Ontem");
    expect(dayLabel(new Date(2026, 10, 1, 9).toISOString(), now)).toBe("01/11/2026");
  });
});
