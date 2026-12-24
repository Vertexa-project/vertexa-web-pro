// Cadastro rápido do paciente dentro do compromisso (Quadro #3428, C17). Puro.
import { isValidCpf, phoneKey } from "./patientImport";
import { maskPhone } from "./publicBooking";

export interface QuickPatient { name: string; phone: string; email: string; birthDate: string; cpf: string; postalCode: string; address: string }
export const EMPTY_QUICK: QuickPatient = { name: "", phone: "", email: "", birthDate: "", cpf: "", postalCode: "", address: "" };

export function quickPatientError(p: QuickPatient): string | null {
  if (p.name.trim().length < 2) return "Informe o nome do paciente.";
  if (!phoneKey(p.phone)) return "Informe o telefone com WhatsApp, com DDD.";
  if (p.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email.trim())) return "E-mail inválido.";
  if (p.cpf.trim() && !isValidCpf(p.cpf)) return "CPF inválido.";
  if (p.postalCode.trim() && p.postalCode.replace(/\D/g, "").length !== 8) return "CEP inválido.";
  return null;
}

/** Telefone como se lê, (92) 90000-1234; o que não é número do Brasil fica como foi digitado. */
export function phoneText(raw: string | null | undefined): string {
  const key = phoneKey(raw ?? "");
  return key ? maskPhone(key) : (raw ?? "").trim();
}

const MESSAGES: [string, string][] = [
  ["EMAIL_IN_USE", "Este e-mail já está em outro cadastro. Deixe o e-mail em branco ou busque o paciente."],
  ["INVALID_PHONE", "Informe o telefone com WhatsApp, com DDD."],
  ["INVALID_CPF", "CPF inválido."],
  ["INVALID_EMAIL", "E-mail inválido."],
  ["INVALID_BIRTH_DATE", "Data de nascimento inválida."],
  ["INVALID_POSTAL_CODE", "CEP inválido."],
  ["INVALID_NAME", "Informe o nome do paciente."],
  ["forbidden", "Seu perfil não pode cadastrar paciente por aqui."],
];

/** Mensagem clara para o erro que o banco devolveu; sem correspondência, a padrão. */
export function agendaErrorText(error: unknown, fallback: string): string {
  const msg = String((error as { message?: unknown } | null)?.message ?? "");
  return MESSAGES.find(([code]) => msg.includes(code))?.[1] ?? fallback;
}
