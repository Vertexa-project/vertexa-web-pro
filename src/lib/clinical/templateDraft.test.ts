import { describe, expect, it } from "vitest";

import { templateErrorMessage } from "@/lib/api/clinicalTemplates";
import { canReuse, moveItem, newField, newSection, parseOptions, slugify, toDraft, toSections, validateDraft } from "./templateDraft";

describe("editor de modelo — rascunho", () => {
  it("slugify tira acento, vira a-z_0-9 e sempre começa com letra", () => {
    expect(slugify("Doenças e cirurgias")).toBe("doencas_e_cirurgias");
    expect(slugify("  Peso (kg)  ")).toBe("peso_kg");
    expect(slugify("123")).toBe("c_123");
    expect(slugify("???")).toBe("c");
    expect(slugify("a".repeat(60)).length).toBeLessThanOrEqual(40);
  });

  it("só relato pode ser reaproveitado", () => {
    expect(canReuse("relato")).toBe(true);
    expect(canReuse("achado")).toBe(false);
    expect(canReuse("hipotese")).toBe(false);
    expect(canReuse("plano")).toBe(false);
  });

  it("campos e seções novos ganham identificador pelo nome, sem repetir; os já salvos mantêm o seu", () => {
    const s = newSection();
    s.title = "Histórico";
    s.fields = [
      { ...newField(), label: "Medicações em uso", reuse: true },
      { ...newField(), label: "Medicações em uso" },
      { ...newField(), id: "antigo", label: "Nome mudou de lugar" },
    ];
    const out = toSections([s]);
    expect(out[0].id).toBe("historico");
    expect(out[0].fields.map((f) => f.id)).toEqual(["medicacoes_em_uso", "medicacoes_em_uso_2", "antigo"]);
    expect(out[0].fields[0].reuse).toBe(true);
  });

  it("achado, hipótese e plano nunca saem marcados como reaproveitáveis, mesmo se o rascunho tinha a marca", () => {
    const s = newSection();
    s.title = "Exame";
    s.fields = [{ ...newField(), label: "Peso", type: "number", unit: "kg", nature: "achado", reuse: true }];
    const f = toSections([s])[0].fields[0];
    expect(f.reuse).toBe(false);
    expect(f.unit).toBe("kg");
  });

  it("escolha leva as opções sem repetição; unidade só em número", () => {
    expect(parseOptions("A\n\n B \nA")).toEqual(["A", "B"]);
    const s = newSection();
    s.title = "X";
    s.fields = [
      { ...newField(), label: "Tipo", type: "choice", optionsText: "Presencial\nOnline" },
      { ...newField(), label: "Texto", type: "text", unit: "kg" },
    ];
    const [a, b] = toSections([s])[0].fields;
    expect(a.options).toEqual(["Presencial", "Online"]);
    expect(b.unit).toBeUndefined();
  });

  it("abrir um modelo antigo (sem natureza) classifica exame físico como achado e não deixa reaproveitar", () => {
    const d = toDraft([
      { id: "exame_fisico", title: "Exame", fields: [{ id: "peso", label: "Peso", reuse: true }] },
      { id: "medicacoes", title: "Medicações", fields: [{ id: "uso_atual", label: "Uso atual", reuse: true }] },
      { id: "profissional", title: "Profissional", system: true, fields: [{ id: "nome", label: "Nome" }] },
    ]);
    expect(d).toHaveLength(2);
    expect(d[0].fields[0]).toMatchObject({ nature: "achado", reuse: false });
    expect(d[1].fields[0]).toMatchObject({ nature: "relato", reuse: true });
  });

  it("validação em português: nome, título, campo, escolha com 2 opções", () => {
    const s = newSection();
    expect(validateDraft("", [s])).toEqual(expect.arrayContaining(["Dê um nome ao modelo."]));
    s.title = "Hábitos";
    s.fields = [{ ...newField(), label: "Sono", type: "choice", optionsText: "só uma" }];
    expect(validateDraft("Meu", [s]).join(" ")).toContain("informe ao menos 2 opções");
    s.fields = [{ ...newField(), label: "Sono", type: "choice", optionsText: "bom\nruim" }];
    expect(validateDraft("Meu", [s])).toEqual([]);
    expect(validateDraft("Meu", [])).toContain("Adicione ao menos uma seção.");
  });

  it("mover item respeita os limites", () => {
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moveItem([1, 2, 3], 2, 3)).toEqual([1, 2, 3]);
  });
});

describe("mensagens de erro dos modelos", () => {
  it("usa a dica específica antes do código geral", () => {
    expect(templateErrorMessage({ message: "INVALID_SECTIONS", hint: "REUSE_ONLY_RELATO" })).toMatch(/Só o que o paciente relata/);
    expect(templateErrorMessage({ message: "TEMPLATE_IN_USE", hint: "USE_ARCHIVE" })).toMatch(/Arquive em vez de apagar/);
    expect(templateErrorMessage({ message: "PLATFORM_READONLY" })).toMatch(/Duplique/);
    expect(templateErrorMessage({ message: "boom" })).toBe("Não foi possível concluir. Tente novamente.");
  });
});
