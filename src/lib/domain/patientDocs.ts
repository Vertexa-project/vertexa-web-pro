// Documentos ao paciente (#2570 E7): regras puras. O servidor (pdoc_* no Postgres) é a autoridade; aqui ficam os campos que se preenchem sozinhos,
// o texto do modelo já preenchido, o que ainda falta preencher e as mensagens de erro em português.
import { formatCpf, isoDateBR } from "@/lib/domain/clinicalDocs";

export interface PdocField { key: string; label: string }
/** Campos que o modelo aceita entre chaves duplas. Mesma lista do banco (private.pdoc_fields). */
export const PDOC_FIELDS: PdocField[] = [
  { key: "paciente_nome", label: "Nome do paciente" },
  { key: "paciente_cpf", label: "CPF do paciente" },
  { key: "paciente_nascimento", label: "Data de nascimento do paciente" },
  { key: "paciente_endereco", label: "Endereço do paciente" },
  { key: "profissional_nome", label: "Nome da profissional" },
  { key: "profissional_registro", label: "Registro da profissional (CRM etc.)" },
  { key: "profissional_endereco", label: "Endereço da profissional" },
  { key: "profissional_telefone", label: "Telefone da profissional" },
  { key: "consulta_data", label: "Data da consulta" },
  { key: "consulta_inicio", label: "Hora de início da consulta" },
  { key: "consulta_fim", label: "Hora de fim da consulta" },
  { key: "local", label: "Local do atendimento" },
  { key: "clinica_nome", label: "Nome da clínica" },
  { key: "data_hoje", label: "Data de hoje" },
];
const FIELD_LABEL = new Map(PDOC_FIELDS.map((f) => [f.key, f.label]));
export const fieldLabel = (key: string): string => FIELD_LABEL.get(key) ?? key;
export const fieldToken = (key: string): string => `{{${key}}}`;

const TOKEN_RE = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

export interface PdocContext {
  patient: { id: string; name: string; birth_date: string | null };
  professional: { id: string; name: string; registry_number: string | null; specialty: string | null; address: string | null; phone: string | null } | null;
  clinic_name: string;
  default_place: string;
  event: { source: "agenda" | "encounter"; start: string | null; end: string | null; agenda_appointment_id?: string; encounter_id?: string; place?: string | null } | null;
  recent_appointments: { id: string; title: string | null; start: string; end: string | null; place?: string | null }[];
  can_emit: boolean;
}

// Horário no fuso do computador de quem emite, o mesmo que a Agenda mostra (D192: a Dra. atende em Rio Preto e em Manaus).
/** yyyy-mm-dd da data no fuso de quem usa. */
export function dateInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}
/** HH:MM no fuso de quem usa. */
export function timeInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}
/** Junta o dia e a hora digitados (no fuso de quem usa) em ISO; vazio ou inválido = null. */
export function combineBrt(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const d = new Date(`${date}T${time}:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export interface PdocInputs { eventDate: string; startTime: string; endTime: string; place: string; cpf: string; patientAddress: string }

export function todayBR(now: Date = new Date()): string {
  return isoDateBR(dateInputValue(now.toISOString()));
}

/** Valor de cada campo; vazio = ainda falta preencher. */
export function buildFieldValues(ctx: PdocContext, i: PdocInputs, now: Date = new Date()): Record<string, string> {
  const pro = ctx.professional;
  const cpfDigits = i.cpf.replace(/\D/g, "");
  return {
    paciente_nome: ctx.patient.name,
    paciente_cpf: cpfDigits.length === 11 ? formatCpf(cpfDigits) : "",
    paciente_nascimento: ctx.patient.birth_date ? isoDateBR(ctx.patient.birth_date) : "",
    paciente_endereco: i.patientAddress.trim(),
    profissional_nome: pro?.name ?? "",
    profissional_registro: pro?.registry_number ?? "",
    profissional_endereco: pro?.address ?? "",
    profissional_telefone: pro?.phone ?? "",
    consulta_data: i.eventDate ? isoDateBR(i.eventDate) : "",
    consulta_inicio: i.startTime,
    consulta_fim: i.endTime,
    local: i.place.trim(),
    clinica_nome: ctx.clinic_name,
    data_hoje: todayBR(now),
  };
}

/** Troca os campos conhecidos pelo valor; campo sem valor fica como {{campo}} para a revisão apontar. */
export function renderTemplate(body: string, values: Record<string, string>): string {
  return body.replace(TOKEN_RE, (_whole, key: string) => {
    const v = values[key.toLowerCase()];
    return v && v.trim() ? v : fieldToken(key.toLowerCase());
  });
}

/** Campos que ainda aparecem entre chaves no texto, sem repetir. */
export function pendingFields(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(TOKEN_RE)) { const k = m[1].toLowerCase(); if (!out.includes(k)) out.push(k); }
  return out;
}
export const hasStrayBraces = (text: string): boolean => /\{\{|\}\}/.test(text.replace(TOKEN_RE, ""));

/** Campos usados pelo modelo, na ordem em que aparecem (para a tela do modelo mostrar o que ele preenche sozinho). */
export const fieldsInBody = (body: string): string[] => pendingFields(body);

export interface IssueErrors { title?: string; text?: string; cpf?: string; time?: string }
export function validateIssue(i: { title: string; text: string; cpf: string; eventDate: string; startTime: string; endTime: string }): IssueErrors {
  const e: IssueErrors = {};
  if (!i.title.trim()) e.title = "Informe o título do documento.";
  const pending = pendingFields(i.text);
  if (i.text.trim().length < 10) e.text = "Escreva o texto do documento.";
  else if (pending.length > 0) e.text = `Falta preencher: ${pending.map(fieldLabel).join(", ")}. Preencha acima ou apague o trecho do texto.`;
  else if (hasStrayBraces(i.text)) e.text = "O texto tem chaves {{ }} soltas. Apague ou complete o campo.";
  if (i.cpf.trim() && i.cpf.replace(/\D/g, "").length !== 11) e.cpf = "O CPF deve ter 11 dígitos.";
  if (i.startTime && i.endTime && i.startTime > i.endTime) e.time = "A hora de fim é antes da hora de início.";
  return e;
}

const ERROR_TEXT: Record<string, string> = {
  INVALID_FIELD: "O texto usa um campo que não existe. Use só os campos da lista (ex.: {{paciente_nome}}).",
  INVALID_BODY: "O texto do modelo precisa ter entre 10 e 8000 letras.",
  INVALID_TITLE: "Dê um nome ao modelo (até 80 letras).",
  INVALID_SCOPE: "Escolha de quem é o modelo.",
  PLATFORM_READONLY: "O modelo da Vertexa não pode ser alterado. Copie para criar o seu.",
  TEMPLATE_ARCHIVED: "Esse modelo está arquivado. Restaure para continuar.",
  INVALID_REGISTRY: "O registro deve ter entre 3 e 40 caracteres (ex.: CRM-SP 123456).",
  INVALID_PHONE: "Telefone inválido. Use só números, espaço, parênteses, + e traço.",
  INVALID_ADDRESS: "O endereço tem até 240 letras.",
  FIELDS_PENDING: "Ainda há campos sem preencher no texto. Preencha ou apague o trecho.",
  CONTENT_REQUIRED: "Escreva o texto do documento.",
  EVENT_INVALID: "A hora de fim é antes da hora de início.",
  PLACE_TOO_LONG: "O local tem até 200 letras.",
  APPOINTMENT_INVALID: "Essa consulta não é deste paciente.",
  NOT_FOUND: "Esse modelo não está disponível para você.",
  P0002: "Esse modelo não está disponível para você.",
};
export function pdocErrorMessage(e: unknown): string {
  const err = e as { message?: string; hint?: string; code?: string } | null;
  const raw = `${err?.hint ?? ""} ${err?.message ?? ""} ${err?.code ?? ""}`;
  if (err?.code === "23505" || raw.includes("duplicate key")) return "Já existe um modelo com esse nome. Escolha outro nome.";
  for (const [code, text] of Object.entries(ERROR_TEXT)) if (raw.includes(code)) return text;
  if (raw.includes("REGISTRY_REQUIRED")) return "Cadastre seu registro (CRM etc.) em Configurações › Modelos de documento ao paciente para emitir.";
  if (raw.includes("CPF_INVALID")) return "CPF inválido.";
  if (err?.code === "42501" || raw.includes("forbidden") || raw.includes("FORBIDDEN")) return "Você não tem permissão para esta ação.";
  return "Não foi possível concluir. Tente novamente.";
}

export interface PdocTemplateLike { title: string; body: string }
export const matchesTemplateSearch = (r: PdocTemplateLike, q: string): boolean => {
  const n = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const t = n(q.trim());
  return !t || n(r.title).includes(t) || n(r.body).includes(t);
};
