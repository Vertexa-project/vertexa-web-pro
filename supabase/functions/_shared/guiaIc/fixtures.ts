// Biblioteca semente do guia de IC (Coração em Equilíbrio) e dados fictícios para testes e prévias. A mesma JSON gera o seed da migration
// (scripts/c3183/build-seed.mjs); a Edge Function e o painel leem a biblioteca do banco, por clínica.
import bibliotecaJson from "./biblioteca-ic.json" with { type: "json" };
import type { Biblioteca, GuiaFacts } from "./types.ts";

export const BIBLIOTECA_IC = bibliotecaJson as unknown as Biblioteca;

/** Paciente fictício: nenhum dado real. O texto clínico traz de propósito nome, CPF, telefone, e-mail, endereço e nascimento para o teste de privacidade. */
export function factsFicticios(over: Partial<GuiaFacts> = {}): GuiaFacts {
  return {
    paciente: { idade: 67, sexo: "m" },
    identidade: { nome: "Antônio Carlos Pereira da Silva", email: "antonio.pereira@exemplo.com.br", telefone: "(98) 99876-5432", nascimento: "1959-03-14", documento: "123.456.789-09", endereco: "Rua das Palmeiras, 120, Bairro Cohama" },
    peso: { kg: 82.4, data: "2026-12-10" },
    medicamentos: [
      { nome: "Carvedilol", dose: "12,5 mg", via: "oral", frequencia: "2 vezes ao dia" },
      { nome: "Furosemida", dose: "40 mg", via: "oral", frequencia: "1 vez ao dia pela manhã" },
    ],
    retorno: { data: "2027-01-14", titulo: "Consulta de retorno", origem: "agenda" },
    contato: { telefone: "(98) 3000-1234" },
    texto_clinico: [
      {
        data: "2026-12-10",
        tipo: "Consulta",
        texto:
          "Antônio Carlos, nascido em 14/03/1959, CPF 123.456.789-09, telefone (98) 99876-5432, e-mail antonio.pereira@exemplo.com.br, mora na Rua das Palmeiras, 120, Bairro Cohama. " +
          "Cardiopatia isquêmica com infarto prévio em 2021. Restrição hídrica de 1500 ml por dia. Orienta reduzir o sal e evitar embutidos. " +
          "Caminhada leve de 30 minutos, 3 vezes por semana. Atualizar vacina da gripe e pneumocócica.",
      },
    ],
    ...over,
  };
}
