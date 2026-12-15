// Resumo por IA (#2576): monta os FATOS (dados reais recortados) da pré-consulta e do retorno. Puro e determinístico.
import type { Fact, FactSet, Source } from "./types.ts";

type Json = { value?: unknown } | string | null | undefined;

export const oneLine = (s: unknown): string => String(s ?? "").replace(/\s+/g, " ").trim();

export function clip(s: string, max: number): string {
  const one = oneLine(s);
  if (one.length <= max) return one;
  const cut = one.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  return `${(stop > max * 0.4 ? cut.slice(0, stop + 1) : cut.replace(/\s+\S*$/, "")).trim()}…`;
}

/** "2026-11-24T13:00:00Z" → "24/11/2026" (America/Sao_Paulo). */
export function dateBR(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}

/** "2026-12-04T05:31:00Z" → "04/12/2026 às 02:31" (America/Sao_Paulo). */
export function dateTimeBR(iso: string | null | undefined): string | null {
  const d = dateBR(iso);
  if (!d || !iso) return d;
  const t = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  return `${d} às ${t}`;
}

/** Número solto gravado com ponto ("81.5") aparece em pt-BR ("81,5"). */
const decimalBR = (v: string): string => (/^-?\d+\.\d+$/.test(v) ? v.replace(".", ",") : v);

const FACT_MAX = 900;
const EXAM_MAX = 1500;
const EMPTY = /^(n[aã]o informado|sem informa[cç][aã]o|nada a registrar|n\/a|-|—)\.?$/i;
const NOT_APPLICABLE = /^n[aã]o se aplica\.?$/i;
const DONT_KNOW = /^n[aã]o sei\.?$/i;
const usable = (v: unknown): string | null => {
  const t = oneLine(v);
  return t && !EMPTY.test(t) ? t : null;
};

// ───────────────────────────── ficha (dados básicos)
export interface PatientBasics { goal: string | null; currentWeight: number | null; targetWeight: number | null; heightCm: number | null }

const num = (n: number): string => String(Math.round(n * 10) / 10).replace(".", ",");

function ficha(p: PatientBasics): { fact: Fact | null; source: Source | null } {
  const parts: string[] = [];
  if (usable(p.goal)) parts.push(`objetivo ${oneLine(p.goal)}`);
  if (p.currentWeight != null && p.currentWeight > 0) parts.push(`peso atual ${num(p.currentWeight)} kg`);
  if (p.targetWeight != null && p.targetWeight > 0) parts.push(`meta ${num(p.targetWeight)} kg`);
  if (p.heightCm != null && p.heightCm > 0) parts.push(`altura ${num(p.heightCm)} cm`);
  if (!parts.length) return { fact: null, source: null };
  const text = parts.join(" · ");
  return { fact: { id: "ficha", sourceId: "ficha", topic: "Ficha", text, date: null }, source: { id: "ficha", kind: "ficha", label: "Dados da ficha do paciente", date: null } };
}

// ───────────────────────────── pré-consulta
export interface PreQuestion { id: string; label: string; section?: string }
export interface PreInput {
  id: string;
  sentAt: string | null;
  answeredAt: string | null;
  questions: PreQuestion[];
  answers: Record<string, string>;
  /** Especialidade escolhida pelo paciente (#1497): cardio | nutri | ambas. */
  area?: string | null;
}
export interface ExamFile {
  id: string;
  title: string | null;
  isImage: boolean;
  /** Texto por página (PDF com texto); null = não foi possível ler. */
  pages: string[] | null;
  tooBig?: boolean;
}

// Mesmos grupos do resumo por regras da tela (src/lib/domain/preConsulta.ts).
const GROUPS: Array<{ label: string; ids: string[] }> = [
  { label: "Objetivo", ids: ["objetivo"] },
  { label: "Peso", ids: ["peso_atual", "historico_peso"] },
  { label: "Saúde e medicações", ids: ["saude", "medicacoes"] },
  { label: "Alimentação e rotina", ids: ["alimentacao", "alimentacao_emocional", "rotina"] },
  { label: "Emocional", ids: ["emocional"] },
  { label: "Atividade física", ids: ["atividade"] },
  { label: "Exames (resposta do paciente)", ids: ["exames"] },
  { label: "Dúvidas", ids: ["duvidas"] },
];

const AREA_LABEL: Record<string, string> = { cardio: "Cardiologia", nutri: "Nutrição", ambas: "Cardiologia e Nutrição" };

export function preConsultaFacts(patient: PatientBasics, pre: PreInput, files: ExamFile[]): FactSet {
  const facts: Fact[] = [];
  const sources: Source[] = [];
  const notes: string[] = [];

  const f = ficha(patient);
  if (f.fact && f.source) { facts.push(f.fact); sources.push(f.source); }

  // "Não se aplica" não é fato (a IA lia como "não"); "Não sei" vira frase explícita para não ser lido como resposta (#1497, D217).
  const answer = (id: string) => {
    const t = usable(pre.answers[id]);
    if (!t || NOT_APPLICABLE.test(t)) return null;
    return DONT_KNOW.test(t) ? "o paciente respondeu que não sabe" : t;
  };
  const byId = new Map(pre.questions.map((q) => [q.id, q] as const));
  const known = new Set(GROUPS.flatMap((g) => g.ids));
  const pcSrc: Source = {
    id: "pre", kind: "pre_consulta", label: `${pre.answeredAt ? "Respostas da pré-consulta" : "Respostas parciais da pré-consulta"}${AREA_LABEL[pre.area ?? ""] ? ` (${AREA_LABEL[pre.area ?? ""]})` : ""}`, date: dateBR(pre.answeredAt ?? pre.sentAt),
  };
  const pcFacts: Fact[] = [];
  for (const g of GROUPS) {
    const parts = g.ids.filter((id) => byId.has(id) && answer(id)).map((id) => answer(id) as string);
    if (parts.length) pcFacts.push({ id: `pre.${g.ids[0]}`, sourceId: "pre", topic: g.label, text: parts.join(" · ").slice(0, FACT_MAX), date: pcSrc.date });
  }
  for (const q of pre.questions) {
    if (!known.has(q.id) && answer(q.id)) {
      const short = clip(q.label.replace(/[?:]\s*$/, ""), 60);
      const section = oneLine(q.section);
      // Pergunta de seção (#1497): o tópico é o título da seção; a pergunta curta vai no texto para a resposta ("Às vezes") não ficar solta.
      if (section) pcFacts.push({ id: `pre.${q.id}`, sourceId: "pre", topic: clip(section, 80), text: `${clip(q.label.split("?")[0] ?? q.label, 90)}: ${answer(q.id) as string}`.slice(0, FACT_MAX), date: pcSrc.date });
      else pcFacts.push({ id: `pre.${q.id}`, sourceId: "pre", topic: short, text: (answer(q.id) as string).slice(0, FACT_MAX), date: pcSrc.date });
    }
  }
  if (pcFacts.length) { facts.push(...pcFacts); sources.push(pcSrc); }

  let n = 0;
  for (const file of files) {
    n += 1;
    const title = oneLine(file.title) || `Exame ${n}`;
    const text = file.pages ? oneLine(file.pages.join(" ")) : "";
    if (text) {
      const id = `ex${n}`;
      sources.push({ id, kind: "exame", label: title, date: null });
      facts.push({ id: `${id}.texto`, sourceId: id, topic: `Exame: ${clip(title, 60)}`, text: text.slice(0, EXAM_MAX), date: null });
    } else if (file.tooBig) {
      notes.push(`O arquivo "${title}" é grande demais para ser lido aqui. Abra o arquivo para conferir.`);
    } else if (file.isImage) {
      notes.push(`O exame "${title}" é uma foto e não foi lido neste resumo. Abra o arquivo para conferir.`);
    } else {
      notes.push(`Não consegui ler o texto do exame "${title}" (pode ser um PDF escaneado). Abra o arquivo para conferir.`);
    }
  }
  return { kind: "pre_consulta", facts, sources, notes };
}

// ───────────────────────────── retorno
export interface TemplateField { id: string; label?: string; nature?: string }
export interface TemplateSection { id: string; title?: string; system?: boolean; fields?: TemplateField[] }
export interface EncounterInput {
  id: string;
  finalizedAt: string;
  sections: TemplateSection[];
  /** "secao.campo" → { value } (formato de clinical_encounters.final_fields). */
  fields: Record<string, Json>;
}
export interface DocInput { id: string; encounterId: string | null; docType: string; title: string; signedAt: string | null; items: string[] }
export interface OrderInput { id: string; title: string | null; createdAt: string; items: Array<{ name: string; status: string }> }
export interface WeightInput { kg: number; at: string }

type Topic = "Queixa" | "Achados" | "Hipóteses" | "Plano e condutas" | "Medicações" | "Exames pedidos" | "Anotações";
const TOPIC_ORDER: Topic[] = ["Queixa", "Achados", "Hipóteses", "Plano e condutas", "Medicações", "Exames pedidos", "Anotações"];

/** Classifica um campo do prontuário por onde ele fica no modelo (id) e, depois, pela natureza do campo. */
export function topicOf(sectionId: string, fieldId: string, nature: string | undefined): Topic {
  if (fieldId === "queixa_principal") return "Queixa";
  if (sectionId === "medicacoes" || sectionId === "suplementos" || fieldId === "medicacao_manipulados" || fieldId === "suplementacao") return "Medicações";
  if (fieldId === "exames_solicitados") return "Exames pedidos";
  if (sectionId === "exame_fisico" || sectionId === "exames_trazidos" || sectionId === "exames") return "Achados";
  if (sectionId === "avaliacao") return "Hipóteses";
  if (["conduta", "combinados", "retorno"].includes(sectionId)) return "Plano e condutas";
  if (nature === "achado") return "Achados";
  if (nature === "hipotese") return "Hipóteses";
  if (nature === "plano") return "Plano e condutas";
  return "Anotações";
}

const PER_ENCOUNTER_TOPIC_MAX = 450;
const ANOTACOES_SECTIONS_SKIP = new Set(["identificacao", "profissional"]);

export function retornoFacts(
  patient: PatientBasics,
  encounters: EncounterInput[],
  docs: DocInput[],
  orders: OrderInput[],
  weights: WeightInput[],
): FactSet {
  const facts: Fact[] = [];
  const sources: Source[] = [];
  const notes: string[] = [];
  const sorted = [...encounters].sort((a, b) => b.finalizedAt.localeCompare(a.finalizedAt)).slice(0, 3);

  const sameDay = (d: string | null) => sorted.filter((x) => dateBR(x.finalizedAt) === d).length > 1;
  for (const e of sorted) {
    // Dois atendimentos no mesmo dia não se misturam: o título leva a hora.
    const date = sameDay(dateBR(e.finalizedAt)) ? dateTimeBR(e.finalizedAt) : dateBR(e.finalizedAt);
    const sid = `enc.${e.id}`;
    sources.push({ id: sid, kind: "atendimento", label: `Atendimento de ${date ?? "data não informada"}`, date });
    const byTopic = new Map<Topic, string[]>();
    for (const sec of e.sections) {
      if (sec.system) continue;
      for (const fld of sec.fields ?? []) {
        const raw = e.fields[`${sec.id}.${fld.id}`];
        const found = usable(raw && typeof raw === "object" ? raw.value : raw);
        if (!found) continue;
        const value = decimalBR(found);
        const topic = topicOf(sec.id, fld.id, fld.nature);
        if (topic === "Anotações" && ANOTACOES_SECTIONS_SKIP.has(sec.id)) continue;
        const label = oneLine(fld.label);
        const line = topic === "Queixa" || topic === "Exames pedidos" || !label ? value : `${label.replace(/\s*\(.*\)\s*$/, "")}: ${value}`;
        byTopic.set(topic, [...(byTopic.get(topic) ?? []), line]);
      }
    }
    for (const topic of TOPIC_ORDER) {
      const lines = byTopic.get(topic);
      if (!lines?.length) continue;
      facts.push({ id: `${sid}.${topic}`, sourceId: sid, topic, text: lines.join(" · ").slice(0, PER_ENCOUNTER_TOPIC_MAX), date });
    }
    for (const d of docs.filter((x) => x.encounterId === e.id)) {
      const items = d.items.map(oneLine).filter(Boolean);
      const kind = d.docType === "receita" ? "Receita emitida" : d.docType === "exames" ? "Pedido de exames emitido" : d.docType === "atestado" ? "Atestado emitido" : "Relatório emitido";
      const did = `doc.${d.id}`;
      sources.push({ id: did, kind: "documento", label: `${kind} em ${dateBR(d.signedAt) ?? date}`, date: dateBR(d.signedAt) ?? date });
      facts.push({ id: did, sourceId: did, topic: d.docType === "receita" ? "Medicações" : d.docType === "exames" ? "Exames pedidos" : kind, text: `${kind}${items.length ? `: ${items.join("; ")}` : d.title ? `: ${oneLine(d.title)}` : ""}`.slice(0, PER_ENCOUNTER_TOPIC_MAX), date: dateBR(d.signedAt) ?? date });
    }
  }

  // Pedidos de exame da secretaria (itens e situação), os mais recentes.
  const ords = [...orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3);
  for (const o of ords) {
    const items = o.items.filter((i) => i.status !== "dismissed");
    if (!items.length) continue;
    const date = dateBR(o.createdAt);
    const oid = `ord.${o.id}`;
    sources.push({ id: oid, kind: "documento", label: `Pedido de exames de ${date}`, date });
    const pending = items.filter((i) => i.status === "pending").map((i) => oneLine(i.name));
    const received = items.filter((i) => i.status === "received").map((i) => oneLine(i.name));
    const text = [received.length ? `já entregues: ${received.join(", ")}` : "", pending.length ? `ainda pendentes: ${pending.join(", ")}` : ""].filter(Boolean).join(" · ");
    facts.push({ id: oid, sourceId: oid, topic: "Exames pedidos", text: `Pedido: ${text}`.slice(0, PER_ENCOUNTER_TOPIC_MAX), date });
  }

  // Peso: do registro mais antigo ao mais novo da janela (sem inferir causa).
  const ws = [...weights].filter((w) => Number.isFinite(w.kg) && w.kg > 0).sort((a, b) => a.at.localeCompare(b.at));
  if (ws.length >= 2) {
    const first = ws[0] as WeightInput;
    const last = ws[ws.length - 1] as WeightInput;
    const diff = Math.round((last.kg - first.kg) * 10) / 10;
    const sinal = diff > 0 ? `+${num(diff)}` : diff < 0 ? `−${num(Math.abs(diff))}` : "0";
    sources.push({ id: "peso", kind: "peso", label: "Registros de peso", date: dateBR(last.at) });
    facts.push({
      id: "peso", sourceId: "peso", topic: "Evolução do peso", date: null,
      text: `${num(first.kg)} kg em ${dateBR(first.at)} → ${num(last.kg)} kg em ${dateBR(last.at)} (${sinal} kg, ${ws.length} registros)${patient.targetWeight ? `; meta ${num(patient.targetWeight)} kg` : ""}`,
    });
  } else if (ws.length === 1) {
    const only = ws[0] as WeightInput;
    sources.push({ id: "peso", kind: "peso", label: "Registros de peso", date: dateBR(only.at) });
    facts.push({ id: "peso", sourceId: "peso", topic: "Evolução do peso", date: null, text: `${num(only.kg)} kg em ${dateBR(only.at)} (um único registro)${patient.targetWeight ? `; meta ${num(patient.targetWeight)} kg` : ""}` });
  }

  if (sorted.length === 0) notes.push("Ainda não há atendimento finalizado deste paciente.");
  else if (encounters.length > sorted.length) notes.push(`Resumo dos ${sorted.length} atendimentos mais recentes.`);
  return { kind: "retorno", facts, sources, notes };
}
