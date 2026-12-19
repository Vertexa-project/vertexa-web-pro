import { describe, expect, it } from "vitest";
import {
  agendaUnitKey, classifyPatients, sameName, cpfIsValid, localToIso, mapSituation, matchService, parseCsv, parsePatients, phoneKey,
  planAppointments, planFiles, planNotes, resolveUnits, storageName, type Row,
} from "./doctoraliaImport";

// Linhas INVENTADAS no formato da exportação da Doctoralia (nunca dado real).
const PAT_CSV = [
  "id,first name,last name,phone,email,date of birth,document,gender,observations,address street,address city",
  `1001,Ana,Teste Um,'(92) 99999-0001,ana.um@exemplo.test,1990-05-17,52998224725,Female,"Linha 1\nLinha 2",Rua Fictícia,Cidade X`,
  `1002,Beto,Teste Dois,'99999000002,,,12345678,Male,,,`,
  `1003,Carla,Teste Três,'123,carla@semponto,2999-01-01,11111111111,,,,`,
  `1004,,,,,,,,,,`,
  `,Sem,Id,,,,,,,,`,
].join("\n");

const services = [
  { id: "s-clin", name: "Consulta Clínica Médica" },
  { id: "s-esp", name: "Consulta Medicina Esportiva" },
  { id: "s-ret", name: "Consulta de Retorno" },
];
const units = [
  { id: "u-main", name: "Unidade principal", is_telemedicine: false },
  { id: "u-tele", name: "Telemedicina", is_telemedicine: true },
  { id: "u-rp", name: "Consultório Júliana Santiago", is_telemedicine: false },
  { id: "u-man", name: "Edifício Vieiralves Business Center", is_telemedicine: false },
];

describe("doctoraliaImport · texto e chaves", () => {
  it("lê CSV com aspas, quebra de linha dentro do campo e BOM", () => {
    const rows = parseCsv(`\uFEFF${PAT_CSV}`);
    expect(rows).toHaveLength(5);
    expect(rows[0]["observations"]).toBe("Linha 1\nLinha 2");
  });
  it("CPF e telefone seguem a regra do servidor", () => {
    expect(cpfIsValid("52998224725")).toBe(true);
    expect(cpfIsValid("11111111111")).toBe(false);
    expect(cpfIsValid("52998224724")).toBe(false);
    expect(phoneKey("+55 (92) 99999-0001")).toBe("92999990001");
    expect(phoneKey("123")).toBeNull();
  });
});

describe("doctoraliaImport · pacientes", () => {
  const p = parsePatients(parseCsv(PAT_CSV), "2026-12-19");
  it("monta nome, sexo, CPF e telefone; ignora o inválido sem derrubar o cadastro", () => {
    expect(p.rows.map((r) => r.source_id)).toEqual(["1001", "1002", "1003"]);
    expect(p.rows[0]).toMatchObject({ name: "Ana Teste Um", sex: "feminino", cpf: "52998224725", phone: "(92) 99999-0001", birth_date: "1990-05-17", email: "ana.um@exemplo.test" });
    expect(p.rows[1]).toMatchObject({ sex: "masculino", cpf: null }); // 8 dígitos não é CPF
    expect(p.rows[2]).toMatchObject({ email: null, phone: null, birth_date: null, cpf: null });
    expect(p.dropped).toEqual({ email: 1, phone: 1, cpf: 1, birth_date: 1 });
  });
  it("linha sem nome ou sem id não entra e diz o motivo", () => {
    expect(p.skipped.map((s) => s.reason)).toEqual(["sem_nome", "sem_id"]);
  });
  it("observações e endereço viram a ficha do cadastro (texto íntegro)", () => {
    expect(p.extras.get("1001")).toBe("Observações: Linha 1\nLinha 2\nRua: Rua Fictícia\nCidade: Cidade X");
    expect(p.extras.has("1002")).toBe(false);
  });
  it("duplicado: mesma pessoa liga ao cadastro que existe; chave repetida com OUTRA pessoa entra separada", () => {
    const rows = parsePatients(
      parseCsv(
        [
          "id,first name,last name,phone,email,date of birth,document,gender",
          "1,Ana,Souza,,a@x.test,,,", "2,Bia,Dois,,,,52998224725,", "3,Caio,Tres,,,2000-01-01,,", "4,Dani,Quatro,,d@x.test,,,",
          "5,Dani,Quatro,,d@x.test,,,", "6,Eva,Quatro,(11) 90000-0000,d@x.test,,,", "7,Fabio,Sete,(11) 90000-0000,,,,",
        ].join("\n"),
      ),
      "2026-12-19",
    ).rows;
    const existing = [
      { patient_id: "e1", email: "A@x.test", name: "Ana Souza", birth_date: null, phone_key: null, cpf_key: null },
      { patient_id: "e2", email: null, name: "Bia Dois", birth_date: null, phone_key: null, cpf_key: "52998224725" },
      { patient_id: "e3", email: null, name: "Caio Tres", birth_date: "2000-01-01", phone_key: null, cpf_key: null },
    ];
    const c = classifyPatients(rows, existing);
    expect(c.map((x) => `${x.source_id}:${x.status}:${x.reason ?? ""}:${x.where ?? ""}`)).toEqual([
      "1:existente:email:clinica", "2:existente:cpf:clinica", "3:existente:nome_nascimento:clinica", "4:novo::", "5:existente:email:arquivo",
      "6:separado:email:arquivo", "7:separado:telefone:arquivo",
    ]);
    expect(c[5]).toMatchObject({ strip: ["email"], force: false });
  });
  it("telefone repetido com outra pessoa: cadastro separado, liberado por force", () => {
    const rows = parsePatients(parseCsv(["id,first name,last name,phone", "1,Gil,Um,(11) 90000-1111", "2,Hana,Dois,(11) 90000-1111", "3,Gil,Um,(11) 90000-1111"].join("\n")), "2026-12-19").rows;
    const c = classifyPatients(rows, []);
    expect(c.map((x) => x.status)).toEqual(["novo", "separado", "existente"]);
    expect(c[1]).toMatchObject({ reason: "telefone", force: true, strip: [] });
  });
  it("mesmo nome pode vir abreviado; sobrenome igual com nome diferente não é a mesma pessoa", () => {
    expect(sameName("Maria Silva", "Maria da Silva Santos")).toBe(true);
    expect(sameName("João Silva", "Maria Silva")).toBe(false);
  });
});

describe("doctoraliaImport · consultas", () => {
  it("agenda -> unidade", () => {
    expect(agendaUnitKey("Telemedicina")).toBe("online");
    expect(agendaUnitKey("Britannia Park Offices")).toBe("riopreto");
    expect(agendaUnitKey("Consultório Júliana Santiago")).toBe("riopreto");
    expect(agendaUnitKey("Consultório Dra. Juliana Santiago - Vieiralves")).toBe("manaus");
    expect(agendaUnitKey("Edifício Vieiralves Business Center")).toBe("manaus");
    expect(agendaUnitKey("Clinica Manaus")).toBe("manaus");
    expect(agendaUnitKey("Outra")).toBeNull();
  });
  it("unidades da clínica por nome e por telemedicina", () => {
    expect(resolveUnits(units)).toEqual({ online: "u-tele", manaus: "u-man", riopreto: "u-rp" });
  });
  it("serviço pelo nome normalizado, sem criar serviço novo", () => {
    expect(matchService("Consulta clínica médica", services)?.id).toBe("s-clin");
    expect(matchService("Consulta Clinica Médica", services)?.id).toBe("s-clin");
    expect(matchService("Consulta médica", services)?.id).toBe("s-clin");
    expect(matchService("Consulta Medicina do Esporte", services)?.id).toBe("s-esp");
    expect(matchService("Consulta medicina esportiva", services)?.id).toBe("s-esp");
    expect(matchService("Consulta de retorno", services)?.id).toBe("s-ret");
    expect(matchService("Nutrição esportiva", services)).toBeNull();
  });
  it("situação e horário no fuso da unidade", () => {
    expect(mapSituation("CanceledByPatient")).toBe("cancelada_paciente");
    expect(mapSituation("CanceledByUser")).toBe("cancelada_profissional");
    expect(["Scheduled", "WaitingForConfirmation", "ConfirmedByPatient", "ConfirmedByAdmin"].map(mapSituation)).toEqual(Array(4).fill("realizada"));
    expect(localToIso("2023-01-16 14:30", "-03:00")).toBe("2023-01-16T17:30:00.000Z");
    expect(localToIso("2023-01-16 14:30", "-04:00")).toBe("2023-01-16T18:30:00.000Z");
    expect(localToIso("lixo", "-03:00")).toBeNull();
  });
  const cons = (o: Partial<Row>): Row => ({ patientId: "1001", agenda: "Telemedicina", service: "Consulta de Retorno", "start time": "2024-03-04 09:00", "end time": "2024-03-04 09:30", "appointment status": "Scheduled", comments: "", eventId: "e1", ...o });
  it("plano: mapeia e separa o que não entra, com o motivo", () => {
    const plan = planAppointments(
      [
        cons({}),
        cons({ eventId: "e2", agenda: "Clinica Manaus", service: "Nutrição esportiva", "appointment status": "CanceledByPatient", comments: "Obs" }),
        cons({ eventId: "e3", patientId: "9999" }),
        cons({ eventId: "e4", "start time": "2030-01-01 10:00" }),
        cons({ eventId: "e1" }),
        cons({ eventId: "e5", "start time": "x" }),
      ],
      { patientIds: new Set(["1001"]), unitIds: resolveUnits(units), services, now: new Date("2026-12-19T12:00:00Z") },
    );
    expect(plan.rows).toHaveLength(2);
    expect(plan.rows[0]).toMatchObject({ unit_id: "u-tele", service_id: "s-ret", type: "retorno", situation: "realizada", timezone: "America/Sao_Paulo", starts_at: "2024-03-04T12:00:00.000Z" });
    expect(plan.rows[1]).toMatchObject({ unit_id: "u-man", service_id: null, situation: "cancelada_paciente", timezone: "America/Manaus", notes: "Obs", title: "Nutrição esportiva" });
    expect(plan.noService).toBe(1);
    expect(plan.skipped.map((s) => `${s.source_id}:${s.reason}`)).toEqual(["e3:paciente_fora_da_lista", "e4:consulta_futura", "e1:repetida_no_arquivo", "e5:data_invalida"]);
  });
});

describe("doctoraliaImport · notas e anexos", () => {
  const ehr = (o: Partial<Row>): Row => ({ patientId: "1001", episodeId: "ep-1", appointmentId: "", sequence: "1", date: "2024-03-04", title: "Clinical note", value: "Texto A", ...o });
  it("um episódio vira uma nota na ordem da sequência, texto íntegro, com a consulta ligada", () => {
    const { rows, skipped } = planNotes([
      ehr({ sequence: "2", value: "Segunda\nlinha" }),
      ehr({ sequence: "1", appointmentId: "e1", value: "Primeira" }),
      ehr({ sequence: "3", title: "Medication", value: "Dose X" }),
      ehr({ episodeId: "ep-2", value: "   " }),
      ehr({ episodeId: "ep-3", date: "lixo" }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source_id: "ep-1", appointment_source_id: "e1", text: "Primeira\n\nSegunda\nlinha\n\nMedicação: Dose X", parts: 3, at: "2024-03-04T12:00:00-03:00" });
    expect(skipped.map((s) => s.reason)).toEqual(["nota_vazia", "data_invalida"]);
  });
  it("anexos: só formato suportado e de paciente da lista; nome seguro no storage, original no título", () => {
    const { rows, skipped } = planFiles(
      [
        { patientId: "1001", episodeId: "ep-1", "attachment name": "Exame 1.pdf", "attachment path": "Attachments/1001/aaa-Exame-1.pdf" },
        { patientId: "1001", episodeId: "ep-1", "attachment name": "x.exe", "attachment path": "Attachments/1001/x.exe" },
        { patientId: "9", episodeId: "ep-9", "attachment name": "y.pdf", "attachment path": "Attachments/9/y.pdf" },
      ],
      new Set(["1001"]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Exame 1.pdf", mime: "application/pdf", source_id: "1001|Attachments/1001/aaa-Exame-1.pdf" });
    expect(skipped.map((s) => s.reason)).toEqual(["formato_nao_suportado", "paciente_fora_da_lista"]);
    expect(storageName("Exame de Sângue (2).PDF")).toBe("exame-de-sangue-2.pdf");
  });
});
