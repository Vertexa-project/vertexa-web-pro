import { describe, expect, it } from "vitest";

import {
  buildFieldValues, combineBrt, dateInputValue, fieldsInBody, hasStrayBraces, matchesTemplateSearch, pdocErrorMessage, PDOC_FIELDS, pendingFields, renderTemplate, timeInputValue,
  validateIssue, type PdocContext,
} from "./patientDocs";

const CTX: PdocContext = {
  patient: { id: "p1", name: "Maria Fictícia", birth_date: "1990-05-17" },
  professional: { id: "pr1", name: "Dra. Fictícia", registry_number: "CRM-SP 123456", specialty: "Clínica médica", address: "Rua Fictícia, 100", phone: "(17) 3000-0000" },
  clinic_name: "Clínica Fictícia", default_place: "Clínica Fictícia — Rua Fictícia, 100", event: null, recent_appointments: [], can_emit: true,
};
const INPUTS = { eventDate: "2026-12-03", startTime: "09:15", endTime: "10:00", place: "Clínica Fictícia", cpf: "52998224725", patientAddress: "" };
const BODY = "Declaro que {{paciente_nome}}, CPF {{paciente_cpf}}, nascido(a) em {{ paciente_nascimento }}, esteve em consulta em {{consulta_data}}, das {{consulta_inicio}} às {{consulta_fim}}, em {{local}}.";

describe("documentos ao paciente · campos que se preenchem sozinhos", () => {
  it("preenche paciente, CPF formatado, nascimento, data e horas da consulta e local", () => {
    const out = renderTemplate(BODY, buildFieldValues(CTX, INPUTS));
    expect(out).toBe("Declaro que Maria Fictícia, CPF 529.982.247-25, nascido(a) em 17/05/1990, esteve em consulta em 03/12/2026, das 09:15 às 10:00, em Clínica Fictícia.");
    expect(pendingFields(out)).toEqual([]);
  });
  it("campo sem valor continua entre chaves para a revisão apontar (CPF vazio, hora de fim vazia)", () => {
    const out = renderTemplate(BODY, buildFieldValues(CTX, { ...INPUTS, cpf: "", endTime: "" }));
    expect(pendingFields(out)).toEqual(["paciente_cpf", "consulta_fim"]);
    expect(out).toContain("{{paciente_cpf}}");
  });
  it("CPF incompleto não entra no texto", () => {
    expect(buildFieldValues(CTX, { ...INPUTS, cpf: "123" }).paciente_cpf).toBe("");
  });
  it("campos da profissional e da clínica vêm do cadastro", () => {
    const v = buildFieldValues(CTX, INPUTS, new Date("2026-12-10T15:00:00Z"));
    expect(v).toMatchObject({ profissional_nome: "Dra. Fictícia", profissional_registro: "CRM-SP 123456", profissional_endereco: "Rua Fictícia, 100", profissional_telefone: "(17) 3000-0000", clinica_nome: "Clínica Fictícia", data_hoje: "10/12/2026" });
  });
  it("sem registro cadastrado o campo fica pendente em vez de sair em branco", () => {
    const out = renderTemplate("Registro {{profissional_registro}}.", buildFieldValues({ ...CTX, professional: { ...CTX.professional!, registry_number: null } }, INPUTS));
    expect(pendingFields(out)).toEqual(["profissional_registro"]);
  });
  it("fuso de quem usa, igual à Agenda: o horário digitado volta igual e bate com o relógio local (D192)", () => {
    const iso = combineBrt("2026-12-03", "09:15")!;
    expect(new Date(iso).getHours()).toBe(9);
    expect(new Date(iso).getMinutes()).toBe(15);
    expect(dateInputValue(iso)).toBe("2026-12-03");
    expect(timeInputValue(iso)).toBe("09:15");
    const late = combineBrt("2026-12-03", "23:50")!;
    expect(dateInputValue(late)).toBe("2026-12-03");
    expect(combineBrt("", "09:15")).toBeNull();
    expect(combineBrt("2026-12-03", "")).toBeNull();
  });
  it("a lista de campos do navegador é a mesma que o banco aceita", () => {
    expect(PDOC_FIELDS.map((f) => f.key)).toEqual(["paciente_nome", "paciente_cpf", "paciente_nascimento", "paciente_endereco", "profissional_nome", "profissional_registro", "profissional_endereco",
      "profissional_telefone", "consulta_data", "consulta_inicio", "consulta_fim", "local", "clinica_nome", "data_hoje"]);
    expect(fieldsInBody(BODY)).toEqual(["paciente_nome", "paciente_cpf", "paciente_nascimento", "consulta_data", "consulta_inicio", "consulta_fim", "local"]);
  });
});

describe("revisão antes de emitir", () => {
  const ok = { title: "Declaração de comparecimento", text: "Declaro que Maria esteve em consulta hoje.", cpf: "", eventDate: "2026-12-03", startTime: "09:00", endTime: "10:00" };
  it("texto pronto passa", () => { expect(validateIssue(ok)).toEqual({}); });
  it("campo pendente barra e diz qual falta em português", () => {
    const e = validateIssue({ ...ok, text: "Declaro que {{paciente_nome}} esteve aqui, CPF {{paciente_cpf}}." });
    expect(e.text).toBe("Falta preencher: Nome do paciente, CPF do paciente. Preencha acima ou apague o trecho do texto.");
  });
  it("título vazio, texto curto, CPF incompleto e hora de fim antes do início", () => {
    expect(validateIssue({ ...ok, title: " " }).title).toBeDefined();
    expect(validateIssue({ ...ok, text: "oi" }).text).toBe("Escreva o texto do documento.");
    expect(validateIssue({ ...ok, cpf: "123" }).cpf).toBeDefined();
    expect(validateIssue({ ...ok, startTime: "10:00", endTime: "09:00" }).time).toBeDefined();
  });
  it("chaves soltas no texto barram", () => {
    expect(hasStrayBraces("abra {{ sem fechar")).toBe(true);
    expect(validateIssue({ ...ok, text: "Declaro que Maria }} esteve em consulta." }).text).toMatch(/chaves/);
  });
  it("mensagens de erro do banco viram português simples", () => {
    expect(pdocErrorMessage({ message: "INVALID_FIELD", hint: "nome_do_paciente" })).toMatch(/campo que não existe/);
    expect(pdocErrorMessage({ message: "REGISTRY_REQUIRED" })).toMatch(/Cadastre seu registro/);
    expect(pdocErrorMessage({ message: "forbidden", code: "42501" })).toBe("Você não tem permissão para esta ação.");
    expect(pdocErrorMessage({ code: "23505", message: "duplicate key value" })).toMatch(/Já existe um modelo/);
    expect(pdocErrorMessage(new Error("boom"))).toBe("Não foi possível concluir. Tente novamente.");
  });
  it("busca de modelo ignora acento e caixa", () => {
    expect(matchesTemplateSearch({ title: "Declaração de comparecimento", body: "x" }, "DECLARACAO")).toBe(true);
    expect(matchesTemplateSearch({ title: "Outro", body: "texto" }, "zzz")).toBe(false);
  });
});
