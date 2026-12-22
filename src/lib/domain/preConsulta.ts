// Pré-consulta (A1): tipos, perguntas padrão e "Resumo para a consulta" em modo demonstração (determinístico, sem IA).
// As perguntas padrão espelham private.pre_consulta_default_questions() na migration 20261124100000 (roteiro de anamnese da reunião).

export type PreConsultaStatus = "enviada" | "rascunho" | "respondida" | "cancelada";
export type QuestionType = "short" | "long";
/** Área da pergunta (#1497): geral = todos; cardio/nutri = só quem escolheu a especialidade (ou as duas); ambas = só quem escolheu as duas. Ausente = geral. */
export type QuestionArea = "geral" | "cardio" | "nutri" | "ambas";
/** Especialidade escolhida pelo paciente no app. */
export type ChosenArea = "cardio" | "nutri" | "ambas";
export interface PreConsultaQuestion { id: string; label: string; type: QuestionType; section?: string; area?: QuestionArea }

export interface PreConsultaRow {
  id: string;
  patient_id: string;
  appointment_id: string | null;
  appointment_starts_at: string | null;
  status: PreConsultaStatus;
  source: "auto" | "manual";
  questions: PreConsultaQuestion[];
  answers: Record<string, string>;
  /** Especialidade escolhida pelo paciente; null = não escolheu (ou o questionário não tem perguntas por área). */
  area_escolhida?: ChosenArea | null;
  sent_at: string;
  answered_at: string | null;
  canceled_at: string | null;
}

export interface PreConsultaFile { document_id: string; title: string | null; file_path: string; mime_type: string | null; exam_name?: string | null; exam_date?: string | null }

export const DEFAULT_QUESTIONS: PreConsultaQuestion[] = [
  { id: "objetivo", label: "Qual é o seu principal objetivo com o acompanhamento?", type: "long" },
  { id: "peso_atual", label: "Quanto você pesa e mede hoje? (pode ser aproximado)", type: "short" },
  { id: "historico_peso", label: "Como seu peso variou nos últimos anos? Teve fases de ganho ou perda?", type: "long" },
  { id: "rotina", label: "Como é a sua rotina de trabalho e de sono? (horários e horas de sono por noite)", type: "long" },
  { id: "alimentacao", label: "Como é a sua alimentação em um dia comum? Quantas refeições faz e em que horários?", type: "long" },
  { id: "alimentacao_emocional", label: "Passa por períodos de pouca comida, exagero ou de comer por ansiedade ou emoção? Conte como acontece.", type: "long" },
  { id: "atividade", label: "Que atividade física você pratica hoje e quantas vezes por semana?", type: "short" },
  { id: "saude", label: "Tem alguma doença, cirurgia ou sintoma que a equipe deva saber? (ex.: gastrite, refluxo, pressão)", type: "long" },
  { id: "medicacoes", label: "Usa medicamentos, suplementos ou hormônios? Quais e em que dose?", type: "long" },
  { id: "exames", label: "Fez exames de sangue ou de imagem recentes? Se tiver, anexe nesta tela.", type: "short" },
  { id: "emocional", label: "Como estão seu estresse, humor e ansiedade ultimamente?", type: "long" },
  { id: "duvidas", label: "Tem mais alguma coisa que queira contar ou perguntar na consulta?", type: "long" },
];

export const MAX_QUESTIONS = 120;
export const MAX_LABEL = 240;
export const MAX_SECTION = 80;

export const AREA_LABEL: Record<ChosenArea, string> = { cardio: "Cardiologia", nutri: "Nutrição", ambas: "Cardiologia e Nutrição" };
export const QUESTION_AREA_LABEL: Record<QuestionArea, string> = { geral: "Todos os pacientes", cardio: "Só Cardiologia", nutri: "Só Nutrição", ambas: "Só quem escolheu as duas" };
const AREAS: QuestionArea[] = ["geral", "cardio", "nutri", "ambas"];

export const questionArea = (q: Pick<PreConsultaQuestion, "area">): QuestionArea => q.area ?? "geral";

/** A pergunta aparece para quem escolheu esta área? Geral sempre; "as duas" vê tudo; sem área escolhida só o geral (mesma regra da RPC). */
export function isQuestionVisible(q: Pick<PreConsultaQuestion, "area">, chosen: ChosenArea | null | undefined): boolean {
  const a = questionArea(q);
  return a === "geral" || chosen === "ambas" || a === chosen;
}

export const hasAreaQuestions = (qs: Array<Pick<PreConsultaQuestion, "area">>): boolean => qs.some((q) => questionArea(q) !== "geral");

export interface SectionGroup<T extends Pick<PreConsultaQuestion, "section">> { section: string | null; items: T[] }

/** Agrupa por título de seção, na ordem em que cada seção aparece pela primeira vez. Pergunta sem seção fica num grupo sem título. */
export function groupBySection<T extends Pick<PreConsultaQuestion, "section">>(items: T[]): Array<SectionGroup<T>> {
  const groups: Array<SectionGroup<T>> = [];
  for (const it of items) {
    const section = it.section?.trim() || null;
    const g = groups.find((x) => x.section === section);
    if (g) g.items.push(it); else groups.push({ section, items: [it] });
  }
  return groups;
}

/** "2026-11-24T13:00:00Z" → "24/11" em America/Sao_Paulo. */
export function dayMonthBR(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).format(d);
}

/** Estado exibido na ficha: "Enviada", "Respondida em dd/mm" etc. */
export function statusText(r: Pick<PreConsultaRow, "status" | "answered_at" | "sent_at">): string {
  switch (r.status) {
    case "respondida": return `Respondida em ${dayMonthBR(r.answered_at)}`;
    case "rascunho": return "Paciente começou a responder";
    case "cancelada": return "Cancelada";
    default: return `Enviada em ${dayMonthBR(r.sent_at)}`;
  }
}

/** O pedido em andamento (o mais recente que não foi cancelado). */
export function currentOf(rows: PreConsultaRow[]): PreConsultaRow | null {
  const live = rows.filter((r) => r.status !== "cancelada");
  return live.length ? live.reduce((a, b) => (a.sent_at >= b.sent_at ? a : b)) : null;
}

/** Identificador da pergunta + resposta, na ordem das perguntas do pedido; só o que o paciente respondeu. */
export function answeredPairs(r: Pick<PreConsultaRow, "questions" | "answers"> & { area_escolhida?: ChosenArea | null }): Array<{ q: PreConsultaQuestion; a: string }> {
  // Questionário com perguntas por área: só entram as da área que o paciente escolheu (as outras não eram para ele).
  const filterArea = hasAreaQuestions(r.questions) && r.area_escolhida != null;
  return r.questions
    .filter((q) => !filterArea || isQuestionVisible(q, r.area_escolhida))
    .map((q) => ({ q, a: (r.answers[q.id] ?? "").trim() }))
    .filter((x) => x.a !== "");
}

/** Respostas da ficha agrupadas por seção (ordem do questionário); sem seção = um grupo só, como antes. */
export function answeredSections(r: Pick<PreConsultaRow, "questions" | "answers"> & { area_escolhida?: ChosenArea | null }): Array<SectionGroup<{ q: PreConsultaQuestion; a: string; section?: string }>> {
  return groupBySection(answeredPairs(r).map((p) => ({ ...p, section: p.q.section })));
}

const clip = (s: string, max = 150): string => {
  const one = s.replace(/\s+/g, " ").trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  return `${(stop > 60 ? cut.slice(0, stop + 1) : cut.replace(/\s+\S*$/, "")).trim()}…`;
};

const SUMMARY_GROUPS: Array<{ label: string; ids: string[] }> = [
  { label: "Objetivo", ids: ["objetivo"] },
  { label: "Peso", ids: ["peso_atual", "historico_peso"] },
  { label: "Saúde e medicações", ids: ["saude", "medicacoes"] },
  { label: "Alimentação e rotina", ids: ["alimentacao", "alimentacao_emocional", "rotina"] },
  { label: "Emocional", ids: ["emocional"] },
  { label: "Atividade física", ids: ["atividade"] },
  { label: "Dúvidas", ids: ["duvidas"] },
];

/**
 * "Resumo para a consulta": até 5 linhas, MODO DEMONSTRAÇÃO (sem IA): só reaproveita, recortado, o que o paciente respondeu —
 * nada é inventado. Perguntas editadas pela clínica (ids fora do roteiro padrão) entram com o texto da própria pergunta.
 * Pronto para trocar por OPENAI_API_KEY quando existir; o selo "Modo demonstração" fica na tela.
 */
export function buildSummary(r: Pick<PreConsultaRow, "questions" | "answers">, fileCount: number): string[] {
  const byId = new Map(r.questions.map((q) => [q.id, q] as const));
  const answer = (id: string) => (r.answers[id] ?? "").trim();
  const lines: string[] = [];
  const known = new Set(SUMMARY_GROUPS.flatMap((g) => g.ids));
  for (const g of SUMMARY_GROUPS) {
    const parts = g.ids.filter((id) => byId.has(id) && answer(id)).map((id) => answer(id));
    if (parts.length) lines.push(`${g.label}: ${clip(parts.join(" · "))}`);
  }
  const sectioned = new Map<string, string[]>();
  for (const q of r.questions) {
    if (known.has(q.id) || q.id === "exames" || !answer(q.id)) continue;
    const short = clip(q.label.replace(/[?:]\s*$/, ""), 60);
    if (q.section?.trim()) sectioned.set(q.section.trim(), [...(sectioned.get(q.section.trim()) ?? []), `${clip(q.label.split("?")[0], 90)}: ${answer(q.id)}`]);
    else lines.push(`${short}: ${clip(answer(q.id), 110)}`);
  }
  for (const [section, parts] of sectioned) lines.push(`${section}: ${clip(parts.join(" · "))}`);
  const exam = answer("exames");
  const examLine = fileCount > 0
    ? `Exames: ${fileCount === 1 ? "1 arquivo anexado" : `${fileCount} arquivos anexados`}${exam ? ` · ${clip(exam, 90)}` : ""}`
    : exam ? `Exames: ${clip(exam)}` : null;
  if (examLine) {
    if (lines.length >= 5) lines.splice(4, lines.length - 4, examLine);
    else lines.push(examLine);
  }
  return lines.slice(0, 5);
}

/** Valida a lista de perguntas da Configurações (mesmas regras da RPC). Devolve a mensagem de erro ou null. */
export function validateQuestions(qs: PreConsultaQuestion[]): string | null {
  if (qs.length < 1) return "Deixe ao menos uma pergunta.";
  if (qs.length > MAX_QUESTIONS) return `No máximo ${MAX_QUESTIONS} perguntas.`;
  if (qs.some((q) => q.label.trim().length < 3)) return "Preencha o texto de todas as perguntas.";
  if (qs.some((q) => q.label.trim().length > MAX_LABEL)) return `Cada pergunta pode ter até ${MAX_LABEL} caracteres.`;
  if (qs.some((q) => (q.section ?? "").trim().length > MAX_SECTION)) return `O título da seção pode ter até ${MAX_SECTION} caracteres.`;
  if (qs.some((q) => q.area !== undefined && !AREAS.includes(q.area))) return "Área da pergunta inválida.";
  return null;
}

/** Id novo e único para pergunta criada na Configurações (minúsculas, números e _). */
export function newQuestionId(existing: string[]): string {
  let i = existing.length + 1;
  while (existing.includes(`pergunta_${i}`)) i += 1;
  return `pergunta_${i}`;
}
