import { describe, expect, it } from "vitest";

import { BIBLIOTECA_IC } from "../../../supabase/functions/_shared/guiaIc/fixtures";
import { setLeaf, textLeaves, textLimit } from "./guideText";

const dados = (id: string) => BIBLIOTECA_IC.secoes.find((s) => s.id === id)!.dados;
describe("texto da cartilha", () => {
  it("mostra só texto de leitura: referências, ícones e campos do plano ficam de fora", () => {
    const all = BIBLIOTECA_IC.secoes.flatMap((s) => textLeaves(s.dados).map((l) => l.path));
    expect(all.length).toBeGreaterThan(80);
    expect(all.some((p) => /referencias|icone|campo_plano|ilustracao|instagram|site|assinatura/.test(p))).toBe(false);
  });
  it("mudar um texto não mexe no resto nem no original", () => {
    const d = dados("medicamentos"), l = textLeaves(d).find((x) => x.path === "/itens/1")!;
    const n = setLeaf(d, l.path, "Novo") as { itens: string[] };
    expect(n.itens[1]).toBe("Novo");
    expect(n.itens[0]).toBe((d as { itens: string[] }).itens[0]);
    expect((d as { itens: string[] }).itens[1]).toBe(l.value);
    expect(l.max).toBe(textLimit(l.value));
  });
});
