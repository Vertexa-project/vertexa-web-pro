import { describe, expect, it } from "vitest";

import { BIBLIOTECA_IC, factsFicticios } from "./fixtures";
import { demoIa } from "./demo";
import { gerarGuia, lerIaSaida, type ModelCall } from "./generate";
import { assertNoIdentity, scrubText } from "./privacy";
import { atualizarMedicamentos, campoVazio, confirmarCampo, editarCampo, estaNoTexto, medDiferencas, montarDoc, validarDoc } from "./plano";
import { buildAiPayload, iaSchema, SYSTEM_PROMPT } from "./prompt";
import { IA_CAMPOS, PLANO_CAMPOS, type GuiaDoc, type IaSaida } from "./types";

const OPTS = { profissionalNome: "Dra. Juliana Teste", profissionalRegistro: "CRM 0000" };
const lib = BIBLIOTECA_IC;

function docDemo(over = {}): GuiaDoc {
  const facts = factsFicticios(over);
  return montarDoc(lib, facts, demoIa(lib, facts), OPTS).doc;
}

describe("biblioteca do guia de IC", () => {
  it("tem as 17 seções do original, na ordem, com a capa primeiro e o plano individual e a contracapa no fim", () => {
    expect(lib.secoes).toHaveLength(17);
    expect(lib.secoes[0]!.id).toBe("capa");
    expect(lib.secoes.slice(-2).map((s) => s.id)).toEqual(["meu_plano_individual", "informacao_acompanhamento"]);
    expect(lib.secoes.filter((s) => s.obrigatoria).map((s) => s.id)).toEqual(["capa", "sinais_de_alerta", "meu_plano_individual", "informacao_acompanhamento"]);
  });
  it("toda ilustração citada existe e toda permitida está cadastrada", () => {
    for (const s of lib.secoes) for (const il of s.ilustracoes_permitidas) expect(lib.ilustracoes[il], `${s.id}:${il}`).toBeDefined();
    for (const il of lib.secoes.find((s) => s.id === "causas")!.dados.itens.map((i: { ilustracao: string }) => i.ilustracao)) expect(lib.ilustracoes[il]).toBeDefined();
  });
  it("não usa travessão nem emoji nos textos", () => {
    const all = JSON.stringify(lib.secoes);
    expect(all).not.toMatch(/—/);
    expect(all).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe("documento: montagem a partir da IA", () => {
  it("campo que a IA preenche vem com confirmar e origem ia; o resto vem do código", () => {
    const d = docDemo();
    const p = d.meu_plano_individual;
    expect(p.causa.origem).toBe("ia");
    expect(p.causa.confirmar).toBe(true);
    expect(p.limite_liquidos_ml.valor).toContain("1500");
    expect(p.peso_referencia_kg).toMatchObject({ valor: "82,4", origem: "prontuario", confirmar: true });
    expect(p.medicamentos.valor).toBe("Carvedilol · 12,5 mg · oral · 2 vezes ao dia\nFurosemida · 40 mg · oral · 1 vez ao dia pela manhã");
    expect(p.retorno.valor).toBe("14/01/2027 · Consulta de retorno");
    expect(p.contato_equipe.valor).toBe("(98) 3000-1234");
  });

  it("campo sem dado no prontuário vira confirmar:true com o que falta, nunca texto inventado", () => {
    const d = docDemo({ texto_clinico: [{ data: "2026-12-10", tipo: "Consulta", texto: "Paciente refere cansaço aos esforços." }], peso: null, retorno: null, contato: { telefone: null }, medicamentos: [] });
    for (const k of PLANO_CAMPOS) {
      const c = d.meu_plano_individual[k];
      expect(c.valor, k).toBe("");
      expect(c.confirmar, k).toBe(true);
      expect(c.falta, k).toBeTruthy();
    }
    expect(d.pendencias.length).toBeGreaterThanOrEqual(PLANO_CAMPOS.length);
  });

  it("valor da IA que não está escrito no prontuário é descartado (número ou assunto inventado)", () => {
    const facts = factsFicticios();
    const ia: IaSaida = { ...demoIa(lib, facts), meu_plano_individual: { ...demoIa(lib, facts).meu_plano_individual, limite_liquidos_ml: { valor: "2000 ml por dia", confirmar: false, falta: null }, sal: { valor: "Dieta hipossódica rigorosa com 2 g de sódio", confirmar: false, falta: null } } };
    const { doc, descartes } = montarDoc(lib, facts, ia, OPTS);
    expect(doc.meu_plano_individual.limite_liquidos_ml.valor).toBe("");
    expect(doc.meu_plano_individual.sal.valor).toBe("");
    expect(descartes.join(" ")).toMatch(/não está escrito no prontuário/);
    expect(estaNoTexto("1500 ml", "Restrição hídrica de 1500 ml por dia")).toBe(true);
    expect(estaNoTexto("1200 ml", "Restrição hídrica de 1500 ml por dia")).toBe(false);
  });

  it("seção e ilustração fora da biblioteca são descartadas; texto adaptado não passa; obrigatórias entram sempre", () => {
    const facts = factsFicticios();
    const base = demoIa(lib, facts);
    const ia: IaSaida = { ...base, secoes: [{ id_biblioteca: "capa", ilustracao_id: "ic_inventada", texto_adaptado: null }, { id_biblioteca: "secao_nova", ilustracao_id: null, texto_adaptado: null }, { id_biblioteca: "agua", ilustracao_id: null, texto_adaptado: "Beba o quanto quiser" }] };
    const { doc, descartes } = montarDoc(lib, facts, ia, OPTS);
    expect(doc.secoes.find((s) => s.id_biblioteca === "capa")!.ilustracao_id).toBe("ic_capa_coracao");
    expect(doc.secoes.some((s) => s.id_biblioteca === "secao_nova")).toBe(false);
    expect(doc.secoes.find((s) => s.id_biblioteca === "agua")!.texto_adaptado).toBeNull();
    expect(descartes.join(" ")).toMatch(/secao_nova|inventada|Texto adaptado/);
    expect(doc.secoes[0]!.id_biblioteca).toBe("capa");
    expect(doc.secoes.slice(-2).map((s) => s.id_biblioteca)).toEqual(["meu_plano_individual", "informacao_acompanhamento"]);
    for (const id of ["sinais_de_alerta", "meu_plano_individual", "informacao_acompanhamento"]) expect(doc.secoes.find((s) => s.id_biblioteca === id)!.incluir).toBe(true);
    // D242: o guia sai inteiro, na ordem da biblioteca, mesmo quando a IA escolhe só algumas seções
    expect(doc.secoes.find((s) => s.id_biblioteca === "causas")!.incluir).toBe(true);
    expect(doc.secoes.filter((s) => s.incluir).map((s) => s.id_biblioteca)).toEqual(lib.secoes.map((s) => s.id));
  });
});

describe("validação e aprovação", () => {
  it("medicamento diferente da prescrição cadastrada BLOQUEIA (dose alterada, medicamento a mais e a menos)", () => {
    const d = docDemo();
    const cad = d.medicamentos_lista;
    expect(validarDoc(d, lib, cad).erros).toEqual([]);
    const dose = { ...d, medicamentos_lista: [{ ...cad[0]!, dose: "25 mg" }, cad[1]!] };
    const v1 = validarDoc(dose, lib, cad);
    expect(v1.ok).toBe(false);
    expect(v1.erros.join(" ")).toMatch(/Carvedilol · 25 mg.*não confere/);
    expect(medDiferencas([...cad, { nome: "Espironolactona", dose: "25 mg", via: null, frequencia: null }], cad)).toHaveLength(1);
    expect(medDiferencas([cad[0]!], cad)).toHaveLength(1);
    expect(medDiferencas([cad[1]!, cad[0]!], cad)).toEqual([]); // ordem não importa
    // texto do campo editado à mão difere da prescrição
    const campo = { ...d, meu_plano_individual: { ...d.meu_plano_individual, medicamentos: { ...d.meu_plano_individual.medicamentos, valor: "Carvedilol 50 mg" } } };
    expect(validarDoc(campo, lib, cad).erros.join(" ")).toMatch(/difere da prescrição/);
    // prescrição mudou depois da geração: aprovar exige atualizar
    const nova = [cad[0]!, { ...cad[1]!, dose: "80 mg" }];
    expect(validarDoc(d, lib, nova).ok).toBe(false);
    expect(validarDoc(atualizarMedicamentos(d, nova), lib, nova).erros).toEqual([]);
  });

  it("campo com valor e ainda não conferido bloqueia a aprovação; editar ou conferir libera; campo em branco é só aviso", () => {
    let d = docDemo();
    const v = validarDoc(d, lib, d.medicamentos_lista);
    expect(v.ok).toBe(false);
    expect(v.bloqueios.some((b) => b.includes("Causa da IC"))).toBe(true);
    expect(v.bloqueios.some((b) => b.includes("Peso de referência"))).toBe(true);
    for (const k of PLANO_CAMPOS) d = confirmarCampo(d, k, true);
    const v2 = validarDoc(d, lib, d.medicamentos_lista);
    expect(v2.bloqueios).toEqual([]);
    expect(v2.ok).toBe(true);
    expect(v2.avisos.some((a) => a.includes("limite de alerta") || a.includes("Limite de alerta"))).toBe(true);
    // editar à mão marca como conferido; apagar volta a "a confirmar"
    d = editarCampo(d, "limite_alerta_peso", "2 kg em 3 dias");
    expect(d.meu_plano_individual.limite_alerta_peso).toMatchObject({ valor: "2 kg em 3 dias", confirmar: false, origem: "manual" });
    d = editarCampo(d, "limite_alerta_peso", "");
    expect(d.meu_plano_individual.limite_alerta_peso).toMatchObject({ valor: "", confirmar: true, origem: "vazio" });
    // medicamentos não se editam no campo
    expect(editarCampo(d, "medicamentos", "Qualquer coisa")).toBe(d);
  });

  it("seção obrigatória desmarcada, ilustração fora da biblioteca e seção repetida são erros", () => {
    const d = docDemo();
    expect(validarDoc({ ...d, secoes: d.secoes.map((s) => (s.id_biblioteca === "sinais_de_alerta" ? { ...s, incluir: false } : s)) }, lib, d.medicamentos_lista).erros.join(" ")).toMatch(/obrigatória/);
    expect(validarDoc({ ...d, secoes: d.secoes.map((s) => (s.id_biblioteca === "capa" ? { ...s, ilustracao_id: "ic_nao_existe" } : s)) }, lib, d.medicamentos_lista).erros.join(" ")).toMatch(/não existe na biblioteca/);
    expect(validarDoc({ ...d, secoes: [...d.secoes, d.secoes[1]!] }, lib, d.medicamentos_lista).erros.join(" ")).toMatch(/repetida/);
    expect(campoVazio("x").confirmar).toBe(true);
  });
});

describe("privacidade: o que vai à IA", () => {
  const facts = factsFicticios();
  const id = facts.identidade;

  it("o payload não leva nome, CPF, telefone, e-mail, endereço nem data de nascimento; leva idade e sexo", () => {
    const { json, payload } = buildAiPayload(lib, facts);
    const low = json.toLowerCase();
    for (const proibido of ["antônio", "antonio", "pereira", "silva", "123.456.789-09", "12345678909", "99876-5432", "998765432", "antonio.pereira", "exemplo.com.br", "rua das palmeiras", "cohama", "14/03/1959", "1959-03-14", "14031959"]) {
      expect(low, proibido).not.toContain(proibido);
    }
    expect(payload.paciente).toEqual({ idade_anos: 67, sexo: "m" });
    expect(json).toContain("Cardiopatia isquêmica"); // o conteúdo clínico continua
    expect(() => assertNoIdentity(json, id)).not.toThrow();
  });

  it("scrubText limpa cada tipo de identificador, com e sem acento e em qualquer caixa", () => {
    const t = scrubText("ANTONIO CARLOS (antônio) CPF 12345678909, tel 98 99876-5432, e-mail ANTONIO.PEREIRA@EXEMPLO.COM.BR, dn: 14/03/1959, CEP 65000-000, Av. Litorânea, 10", id);
    for (const proibido of ["ANTONIO", "antônio", "12345678909", "99876-5432", "EXEMPLO.COM", "14/03/1959", "65000-000", "Litorânea"]) expect(t, proibido).not.toContain(proibido);
    // data de nascimento solta (sem "nascido em") e endereço livre cadastrado, que nenhum padrão genérico reconhece
    expect(scrubText("Exame de 14/03/1959 e 1959-03-14.", id)).not.toMatch(/1959/);
    const livre = { ...id, endereco: "Residencial Sol Nascente apto 5" };
    expect(scrubText("Mora no Residencial Sol Nascente apto 5, perto da praia.", livre)).not.toMatch(/Sol|apto 5|Nascente/);
    expect(scrubText("Pressão 130/80, FE 35% e peso 82 kg em 10/12/2026", id)).toBe("Pressão 130/80, FE 35% e peso 82 kg em 10/12/2026");
  });

  it("assertNoIdentity trava a geração quando sobra identificador (a IA não é chamada)", async () => {
    expect(() => assertNoIdentity('{"texto":"paciente Antonio"}', id)).toThrow(/identity_leak:nome/);
    expect(() => assertNoIdentity('{"t":"cpf 123.456.789-09"}', id)).toThrow(/identity_leak/);
    expect(() => assertNoIdentity('{"t":"nasc 1959-03-14"}', id)).toThrow(/identity_leak:nascimento/);
    let chamada = 0;
    const call: ModelCall = async () => { chamada++; return null; };
    // identificador num lugar que o filtro do texto clínico não cobre (título de seção da biblioteca): a conferência final pega e a IA nem é chamada
    const libSuja = { ...lib, secoes: lib.secoes.map((s, i) => (i === 1 ? { ...s, titulo: "Guia do Antonio Silva" } : s)) };
    await expect(gerarGuia({ lib: libSuja, facts, call, profissionalNome: "x", profissionalRegistro: "y" })).rejects.toThrow(/identity_leak:nome/);
    expect(chamada).toBe(0);
  });

  it("o prompt e o schema não pedem nem aceitam identificadores", () => {
    expect(SYSTEM_PROMPT).toMatch(/Não há nome nem contato/);
    const schema = JSON.stringify(iaSchema(lib));
    expect(schema).not.toMatch(/nome|cpf|telefone|email|nascimento/i);
    expect(Object.keys((iaSchema(lib).properties as Record<string, { properties?: object }>).meu_plano_individual!.properties!)).toEqual([...IA_CAMPOS]);
  });
});

describe("geração: modo demonstração e resposta do modelo", () => {
  it("sem chave: modo demo, determinístico, 17 seções na ordem do guia", async () => {
    const a = await gerarGuia({ lib, facts: factsFicticios(), call: null, profissionalNome: "Dra.", profissionalRegistro: "CRM 1" });
    const b = await gerarGuia({ lib, facts: factsFicticios(), call: null, profissionalNome: "Dra.", profissionalRegistro: "CRM 1" });
    expect(a.modo).toBe("demo");
    expect(a.doc).toEqual(b.doc);
    expect(a.doc.secoes.filter((s) => s.incluir).map((s) => s.id_biblioteca)).toEqual(lib.secoes.map((s) => s.id));
    expect(a.doc.pendencias.join(" ")).toMatch(/Modo demonstração/);
  });

  it("com chave: usa a resposta válida do modelo, manda só o payload limpo e o schema fechado", async () => {
    let visto = { system: "", user: "" };
    const call: ModelCall = async (system, user) => {
      visto = { system, user };
      const facts = factsFicticios();
      return { ...demoIa(lib, facts), meu_plano_individual: { ...demoIa(lib, facts).meu_plano_individual, causa: { valor: "Cardiopatia isquêmica com infarto prévio", confirmar: true, falta: null } } };
    };
    const r = await gerarGuia({ lib, facts: factsFicticios(), call, profissionalNome: "Dra.", profissionalRegistro: "CRM 1" });
    expect(r.modo).toBe("openai");
    expect(r.doc.meu_plano_individual.causa.valor).toBe("Cardiopatia isquêmica com infarto prévio");
    expect(visto.system).toBe(SYSTEM_PROMPT);
    expect(visto.user).not.toMatch(/Antônio|123\.456|99876|exemplo\.com|Palmeiras|1959/i);
  });

  it("resposta inválida duas vezes cai na base determinística com aviso, sem inventar campo", async () => {
    let n = 0;
    const call: ModelCall = async () => { n++; return { qualquer: "coisa" }; };
    const r = await gerarGuia({ lib, facts: factsFicticios(), call, profissionalNome: "Dra.", profissionalRegistro: "CRM 1" });
    expect(n).toBe(2);
    expect(r.modo).toBe("demo");
    expect(r.aviso).toMatch(/fora do formato/);
    for (const k of IA_CAMPOS) expect(r.doc.meu_plano_individual[k].valor).toBe("");
    expect(lerIaSaida(null)).toBeNull();
  });
});
