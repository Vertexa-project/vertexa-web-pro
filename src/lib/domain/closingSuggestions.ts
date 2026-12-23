// Quadro #3428 C10 -> C05: o que a transcrição deixou no rascunho vira SUGESTÃO do fechamento. Nada entra sozinho:
// cada item só vai ao fechamento quando o profissional escolhe, e hipótese sempre nasce oculta do paciente.
// Não há sugestão de diagnóstico, e os campos de medicação e suplementação (que têm dose) não viram conduta.
import type { ClosingData, ReturnDays } from "@/lib/domain/closing";
import type { RecordFields } from "../../../supabase/functions/_shared/clinical/record";

export interface ClosingSuggestions {
  hypotheses: string[];
  conducts: string[];
  exams: string[];
  returnDays: ReturnDays | null;
  returnText: string;
}

const lines = (fields: RecordFields, ...keys: string[]) =>
  keys.flatMap((k) => (fields[k]?.value ?? "").split("\n"))
    .map((l) => l.replace(/^\s*[-•*]\s*/, "").trim().slice(0, 500))
    .filter((l) => l && !/^n[aã]o identificado\.?$/i.test(l));

const DAY_WORDS: Array<[RegExp, ReturnDays]> = [[/\b(30|trinta)\s+dias\b/i, 30], [/\b(60|sessenta)\s+dias\b/i, 60], [/\b(90|noventa)\s+dias\b/i, 90]];

/** Só 30, 60 ou 90 dias ditos com todas as letras; dois prazos diferentes no texto = não escolhe. */
export function returnDaysFrom(text: string): ReturnDays | null {
  const found = DAY_WORDS.filter(([re]) => re.test(text)).map(([, d]) => d);
  return found.length === 1 ? found[0] : null;
}

export function closingSuggestions(fields: RecordFields, closing: ClosingData): ClosingSuggestions {
  const norm = (t: string) => t.trim().toLocaleLowerCase("pt-BR");
  const fresh = (list: string[], taken: Array<{ text: string }>) => {
    const have = new Set(taken.map((x) => norm(x.text)));
    return [...new Set(list)].filter((l) => !have.has(norm(l)));
  };
  const returnText = lines(fields, "retorno.prazo_retorno").join(" ");
  return {
    hypotheses: fresh(lines(fields, "avaliacao.hipoteses_diagnosticas"), closing.hypotheses),
    conducts: fresh(lines(fields, "conduta.orientacoes", "conduta.encaminhamentos", "conduta.plano_acompanhamento"), closing.conducts),
    exams: lines(fields, "conduta.exames_solicitados"),
    returnText,
    returnDays: closing.returnDays || closing.returnOn !== null ? null : returnDaysFrom(returnText),
  };
}
