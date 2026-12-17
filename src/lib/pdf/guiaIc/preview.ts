// Dados fictícios e fonte de imagem em disco para a prévia e os testes do PDF do guia de IC (Node). Nenhum dado real.
import path from "node:path";

import { BIBLIOTECA_IC, factsFicticios } from "../../../../supabase/functions/_shared/guiaIc/fixtures";
import { demoIa } from "../../../../supabase/functions/_shared/guiaIc/demo";
import { confirmarCampo, montarDoc } from "../../../../supabase/functions/_shared/guiaIc/plano";
import { PLANO_CAMPOS, type GuiaDoc, type GuiaFacts } from "../../../../supabase/functions/_shared/guiaIc/types";

export const LIB = BIBLIOTECA_IC;

/** Documento de demonstração com todos os campos conferidos (o que o profissional aprovaria). */
export function guiaDocFicticio(over: Partial<GuiaFacts> = {}, conferido = true): GuiaDoc {
  const facts = factsFicticios(over);
  let doc = montarDoc(LIB, facts, demoIa(LIB, facts), { profissionalNome: "Dra. Juliana Teste", profissionalRegistro: "CRM-SP 000.000" }).doc;
  if (conferido) for (const k of PLANO_CAMPOS) doc = confirmarCampo(doc, k, true);
  return doc;
}

/** Ilustração por caminho de disco (public/biblioteca/ic). */
export const diskIllustration = (id: string): string | null => {
  const il = LIB.ilustracoes[id];
  return il ? path.join(process.cwd(), "public", "biblioteca", "ic", il.arquivo) : null;
};
