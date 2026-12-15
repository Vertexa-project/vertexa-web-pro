import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { MAX_LABEL, MAX_QUESTIONS, MAX_SECTION, validateQuestions } from "./preConsulta";
import { CARDIO_NUTRI_QUESTIONS } from "./preConsultaCardioNutri";

const MIGRATION = resolve(__dirname, "../../../supabase/migrations/20261215150000_c1497_pre_consulta_secoes.sql");

/** O JSON que a função SQL devolve, lido do próprio arquivo da migração. */
function sqlQuestionnaire(): unknown {
  const sql = readFileSync(MIGRATION, "utf8");
  const m = sql.match(/private\.pre_consulta_questionario_cardio_nutri\(\)[\s\S]*?\$json\$([\s\S]*?)\$json\$::jsonb/);
  if (!m) throw new Error("função do questionário não encontrada na migração");
  return JSON.parse(m[1]);
}

describe("questionário Cardiologia e Nutrição (#1497)", () => {
  it("a constante do app espelha a função SQL, pergunta a pergunta, na mesma ordem", () => {
    expect(CARDIO_NUTRI_QUESTIONS).toEqual(sqlQuestionnaire());
  });
  it("passa na validação da clínica: 84 perguntas, ids únicos, textos e seções dentro do limite", () => {
    expect(validateQuestions(CARDIO_NUTRI_QUESTIONS)).toBeNull();
    expect(CARDIO_NUTRI_QUESTIONS).toHaveLength(84);
    expect(CARDIO_NUTRI_QUESTIONS.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    expect(new Set(CARDIO_NUTRI_QUESTIONS.map((q) => q.id)).size).toBe(84);
    expect(CARDIO_NUTRI_QUESTIONS.every((q) => /^[a-z0-9_]{1,40}$/.test(q.id) && q.label.length <= MAX_LABEL && (q.section ?? "").length <= MAX_SECTION)).toBe(true);
  });
  it("segue a ordem e os títulos das seções do PDF; todas as perguntas têm seção e área", () => {
    const sections = [...new Set(CARDIO_NUTRI_QUESTIONS.map((q) => q.section))];
    expect(sections).toEqual([
      "Identificação do paciente",
      "Saúde e hábitos (Cardiologia e Nutrição)",
      "Cardiologia — A. Queixa principal e sintomas", "Cardiologia — B. Histórico de saúde", "Cardiologia — C. Histórico familiar",
      "Cardiologia — D. Hábitos e estilo de vida", "Cardiologia — E. Medicamentos e exames", "Cardiologia — F. Dados complementares",
      "Nutrição — A. Objetivos nutricionais", "Nutrição — B. Histórico corporal", "Nutrição — C. Histórico clínico", "Nutrição — D. Hábitos alimentares",
      "Nutrição — E. Hidratação e funcionamento intestinal", "Nutrição — F. Comportamento alimentar", "Nutrição — G. Rotina e atividade física",
      "Nutrição — H. Preferências e planejamento alimentar",
      "Anamnese integrada — Saúde cardiovascular e metabólica",
    ]);
    expect(CARDIO_NUTRI_QUESTIONS.every((q) => q.section && q.area)).toBe(true);
    const area = (sec: string) => new Set(CARDIO_NUTRI_QUESTIONS.filter((q) => q.section === sec).map((q) => q.area));
    expect(area("Identificação do paciente")).toEqual(new Set(["geral"]));
    expect(area("Cardiologia — A. Queixa principal e sintomas")).toEqual(new Set(["cardio"]));
    expect(area("Nutrição — H. Preferências e planejamento alimentar")).toEqual(new Set(["nutri"]));
    expect(area("Anamnese integrada — Saúde cardiovascular e metabólica")).toEqual(new Set(["ambas"]));
  });
  it("sem repetição: cadastro não é perguntado de novo e peso/altura, sono, estresse, medicamentos e doenças aparecem uma vez só", () => {
    const labels = CARDIO_NUTRI_QUESTIONS.map((q) => q.label.toLowerCase());
    expect(labels.some((l) => /nome completo|data de nascimento|sexo biológico|telefone|e-mail/.test(l))).toBe(false);
    const count = (re: RegExp) => labels.filter((l) => re.test(l)).length;
    expect(count(/peso e altura/)).toBe(1);
    expect(count(/horas dorme/)).toBe(1);
    expect(count(/nível de estresse/)).toBe(1);
    expect(count(/quais medicamentos/)).toBe(1);
    expect(count(/vitaminas, suplementos/)).toBe(1);
    expect(count(/hipertensão arterial, diabetes/)).toBe(1);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
