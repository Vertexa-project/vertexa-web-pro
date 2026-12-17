// Privacidade do que vai à IA (LGPD aprovada pelo cliente no Quadro #3183): o modelo NUNCA recebe nome, CPF, endereço, telefone, e-mail
// nem data de nascimento do paciente (idade e sexo bastam). Duas camadas:
//  1) scrubText: limpa o texto clínico livre (anamnese, conduta) de identificadores, mesmo escritos no meio da frase;
//  2) assertNoIdentity: confere o payload final e lança erro se sobrou qualquer identificador (a função NÃO chama o modelo).
import type { GuiaFacts } from "./types.ts";

const strip = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const digits = (s: string): string => s.replace(/\D/g, "");
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type Identidade = GuiaFacts["identidade"];

/** Partículas de nome que não identificam sozinhas. */
const NAME_STOP = new Set(["de", "da", "do", "das", "dos", "e", "di", "du"]);

const ADDRESS_STOP = new Set(["rua", "avenida", "travessa", "alameda", "praca", "rodovia", "estrada", "bairro", "quadra", "condominio", "apartamento", "bloco", "centro", "casa", "numero"]);
/** Palavras do endereço cadastrado (5+ letras, sem as genéricas): também saem do texto e são conferidas no final. */
export function addressTokens(endereco: string | null): string[] {
  if (!endereco) return [];
  return strip(endereco).split(/[^a-z]+/).filter((t) => t.length >= 5 && !ADDRESS_STOP.has(t));
}

export function nameTokens(nome: string | null): string[] {
  if (!nome) return [];
  return strip(nome).split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !NAME_STOP.has(t));
}

const ACCENTS: Record<string, string> = { a: "[aáàâãä]", e: "[eéèêë]", i: "[iíìîï]", o: "[oóòôõö]", u: "[uúùûü]", c: "[cç]", n: "[nñ]" };
/** Token sem acento -> padrão que casa a palavra com ou sem acento. */
const accentPattern = (token: string): string => [...token].map((ch) => ACCENTS[ch] ?? escapeRe(ch)).join("");

/** Datas de nascimento em todos os formatos usuais (dd/mm/aaaa, dd-mm-aaaa, dd.mm.aaaa, aaaa-mm-dd, ddmmaaaa) a partir de aaaa-mm-dd. */
function birthForms(nasc: string | null): string[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(nasc ?? "");
  if (!m) return [];
  const [, y, mo, d] = m as unknown as [string, string, string, string];
  return [`${d}/${mo}/${y}`, `${d}-${mo}-${y}`, `${d}.${mo}.${y}`, `${y}-${mo}-${d}`, `${d}${mo}${y}`, `${d}/${mo}/${y.slice(2)}`];
}

const CPF_RE = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const CNPJ_RE = /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// telefone BR: (98) 99999-0000, 98 99999-0000, +55 98 99999-0000, 99999-0000 (8 a 9 dígitos com hífen) e sequências de 10 a 13 dígitos
const PHONE_RE = /(?:\+?55[\s.-]?)?(?:\(?\d{2}\)?[\s.-]?)?9?\d{4}[\s.-]\d{4}\b|\b\d{10,13}\b/g;
const CEP_RE = /\b\d{5}-?\d{3}\b/g;
const ADDRESS_RE = /\b(?:rua|r\.|avenida|av\.|travessa|alameda|pra[cç]a|rodovia|estrada|quadra|condom[ií]nio)\s+[^,;\n.]{2,60}(?:,\s*(?:n[ºo.]?\s*)?\d+[^,;\n]{0,30})?/gi;
const BIRTH_LABEL_RE = /\b(?:nascid[oa]\s+em|data\s+de\s+nascimento|dn|nasc\.?)\s*:?\s*\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/gi;

/** Remove identificadores do texto. `identidade` traz o que sabemos do paciente (nome, e-mail, telefone, nascimento, documento, endereço). */
export function scrubText(text: string, id: Identidade): string {
  let out = String(text ?? "");
  if (id.endereco && id.endereco.trim().length >= 6) out = out.split(id.endereco.trim()).join("[endereço removido]");
  out = out.replace(EMAIL_RE, "[e-mail removido]");
  out = out.replace(BIRTH_LABEL_RE, "[data removida]");
  for (const form of birthForms(id.nascimento)) out = out.split(form).join("[data removida]");
  out = out.replace(CPF_RE, "[documento removido]").replace(CNPJ_RE, "[documento removido]");
  out = out.replace(ADDRESS_RE, "[endereço removido]").replace(CEP_RE, "[endereço removido]");
  out = out.replace(PHONE_RE, "[telefone removido]");
  for (const token of [...nameTokens(id.nome), ...addressTokens(id.endereco)]) {
    // palavra inteira, sem diferenciar acento nem caixa
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${accentPattern(token)}(?![\\p{L}\\p{N}])`, "giu"), "[paciente]");
  }
  return out;
}

/** Lança se o texto que vai ao modelo ainda contém algum identificador do paciente. Confere o payload inteiro (JSON). */
export function assertNoIdentity(payload: string, id: Identidade): void {
  const flat = strip(payload);
  const leaks: string[] = [];
  for (const token of nameTokens(id.nome)) {
    if (new RegExp(`(?<![a-z0-9])${escapeRe(token)}(?![a-z0-9])`).test(flat)) leaks.push("nome");
  }
  for (const token of addressTokens(id.endereco)) {
    if (new RegExp(`(?<![a-z0-9])${escapeRe(token)}(?![a-z0-9])`).test(flat)) leaks.push("endereço");
  }
  if (id.email && payload.toLowerCase().includes(id.email.trim().toLowerCase())) leaks.push("e-mail");
  if (EMAIL_RE.test(payload)) leaks.push("e-mail");
  EMAIL_RE.lastIndex = 0;
  const payloadDigits = digits(payload);
  const doc = digits(id.documento ?? "");
  if (doc.length >= 11 && payloadDigits.includes(doc)) leaks.push("documento");
  CPF_RE.lastIndex = 0;
  if (CPF_RE.test(payload)) leaks.push("documento");
  CPF_RE.lastIndex = 0;
  const tel = digits(id.telefone ?? "");
  if (tel.length >= 8 && payloadDigits.includes(tel.slice(-8))) leaks.push("telefone");
  for (const form of birthForms(id.nascimento)) if (payload.includes(form)) leaks.push("nascimento");
  if (id.endereco && id.endereco.trim().length >= 6 && payload.includes(id.endereco.trim())) leaks.push("endereço");
  if (leaks.length > 0) throw new Error(`identity_leak:${[...new Set(leaks)].join(",")}`);
}
