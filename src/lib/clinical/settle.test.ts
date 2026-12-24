import { describe, expect, it } from "vitest";

import { expandFilled, validateAiOutput } from "../../../supabase/functions/_shared/clinical/aiSchema";
import { settleAiFields } from "../../../supabase/functions/_shared/clinical/settle";
import { DEFAULT_SECTIONS, listFieldKeys } from "../../../supabase/functions/_shared/clinical/template";

// Quadro #3428 C10: respostas reais do modelo para a consulta fictícia (D308 e medições de 24/12).
const COMPLAINT = "Estou muito cansado há uns dois meses e com dor de cabeça no fim da tarde";
const TRIGGER = "historia.fatores_desencadeantes";
const HYPOTHESIS = "avaliacao.hipoteses_diagnosticas";
const segments = [{ ord: 1, text: COMPLAINT }, { ord: 2, text: "Tudo começou depois que mudei para o turno da noite." }, { ord: 6, text: "Pode ser apneia do sono." }];
const base = { "objetivo.queixa_principal": { value: COMPLAINT, sources: [1] } };
const settle = (fields: Parameters<typeof settleAiFields>[0], said: unknown = [], hasGap = false) => settleAiFields({ ...base, ...fields }, { segments, said, hasGap });

describe("acertos por regra no rascunho da IA", () => {
  it.each(["Cansaço há uns dois meses", "Sintomas de cansaço iniciaram há cerca de dois meses.", "cansaço e dor de cabeça há cerca de dois meses"])("fator desencadeante que só repete a queixa sai: %s", (value) => {
    const r = settle({ [TRIGGER]: { value, sources: [1] } });
    expect(r[TRIGGER].value).toBe("");
    expect(r["objetivo.queixa_principal"].value).toBe(COMPLAINT);
  });
  it.each([["Mudança para o turno da noite", 2], ["Ansiedade", 1], ["Cansaço depois da mudança de turno", 1]])("causa dita continua: %s", (value, ord) => {
    expect(settle({ [TRIGGER]: { value, sources: [ord] } })[TRIGGER].value).toBe(value);
  });
  describe("doença deduzida do remédio", () => {
    const run = (text: string, value: string, sources = [3]) =>
      settleAiFields({ "medicacoes.uso_atual": { value: "Losartana 50 mg", sources: [3] }, "antecedentes_pessoais.doencas": { value, sources } }, { segments: [{ ord: 3, text }, { ord: 4, text: "Certo." }], said: [], hasGap: false })["antecedentes_pessoais.doencas"].value;
    it("sai quando ninguém falou dela", () => {
      expect(run("Tomo losartana cinquenta miligramas de manhã.", "Hipertensão arterial (uso de losartana)")).toBe("");
      expect(run("Tomo losartana cinquenta miligramas de manhã.", "Hipertensão arterial")).toBe("");
      expect(run("Tomo losartana cinquenta miligramas de manhã.", "Nega outras doenças além da hipertensão para a qual usa losartana.")).toBe("");
    });
    it("fica quando foi dita, também em palavras comuns", () => {
      expect(run("Tomo losartana para pressão alta.", "Hipertensão arterial")).toBe("Hipertensão arterial");
      expect(run("Tomo losartana e tenho asma.", "Hipertensão arterial\nAsma")).toBe("Asma");
      expect(run("Tomo losartana.", "Trombose", [4])).toBe("Trombose");
    });
  });
  it("primeira consulta ou retorno só quando alguém disse", () => {
    const run = (text: string) => settleAiFields({ "identificacao.primeira_ou_retorno": { value: "Primeira consulta", sources: [0] } }, { segments: [{ ord: 0, text }], said: [], hasGap: false })["identificacao.primeira_ou_retorno"].value;
    expect(run("O que trouxe você à consulta hoje?")).toBe("");
    expect(run("É a sua primeira vez aqui?")).toBe("Primeira consulta");
  });
  it("'Nega' só quando houve negativa na fala", () => {
    const run = (text: string) => settleAiFields({ "antecedentes_pessoais.alergias": { value: "Nega alergias", sources: [3] } }, { segments: [{ ord: 3, text }], said: [], hasGap: false })["antecedentes_pessoais.alergias"].value;
    expect(run("Tomo losartana.")).toBe("");
    expect(run("Não tenho alergia a nada.")).toBe("Nega alergias");
  });
  it("orientação dita aparece na conduta e nos combinados, sem trocar o que a IA já separou", () => {
    const A = "conduta.orientacoes", C = "combinados.combinados";
    const said = { value: "Evitar café depois das 16h", sources: [6] }, none = { value: "", sources: [] };
    const run = (a: typeof said | typeof none, c: typeof said | typeof none) => { const r = settle({ [A]: a, [C]: c }); return [r[A], r[C]]; };
    expect(run(none, said)).toEqual([said, said]);
    expect(run(said, none)).toEqual([said, said]);
    expect(run(none, none)).toEqual([none, none]);
    expect(run({ value: "Dormir mais", sources: [6] }, said)[0].value).toBe("Dormir mais");
    expect(settle({ [C]: said })[A]).toBeUndefined();
  });
  it("suspeita dita com dúvida não vira diagnóstico afirmado", () => {
    const said = [{ value: "pode ser apneia do sono", sources: [6] }];
    expect(settle({ [HYPOTHESIS]: { value: "apneia do sono", sources: [6] } }, said)[HYPOTHESIS].value).toBe("pode ser apneia do sono");
    expect(settle({ [HYPOTHESIS]: { value: "Hipertensão\nApneia do sono", sources: [6] } }, said)[HYPOTHESIS].value).toBe("Hipertensão\npode ser apneia do sono");
    expect(settle({ [HYPOTHESIS]: { value: "Apneia do sono", sources: [6] } }, [{ value: "Apneia do sono", sources: [6] }])[HYPOTHESIS].value).toBe("Apneia do sono");
  });
  it("'não identificado' só fica quando houve trecho não entendido", () => {
    const f = { "habitos.sono": { value: "não identificado", sources: [1] } };
    expect(settle(f)["habitos.sono"].value).toBe("");
    expect(settle(f, [], true)["habitos.sono"].value).toBe("não identificado");
  });
  it("'não identificado' sem trecho citado não derruba a resposta; fato sem trecho continua recusado", () => {
    const run = (value: string) => validateAiOutput(expandFilled({ said_hypotheses: [], filled: { historia: [{ key: TRIGGER, value, sources: [] }], habitos: [{ key: "habitos.sono", value: "5 h", sources: [1] }] } }, DEFAULT_SECTIONS), new Set(listFieldKeys(DEFAULT_SECTIONS)), new Set([1]));
    expect(run("Não informado.").ok).toBe(true);
    expect(run("Nega estresse").ok).toBe(false);
    const r = run("não identificado");
    expect(r.ok && [r.fields[TRIGGER].value, r.fields["habitos.sono"].value]).toEqual(["", "5 h"]);
    expect(run("Estresse").ok).toBe(false);
  });
});
