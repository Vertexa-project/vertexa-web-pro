// Editor de modelo de prontuário: rascunho em memória, rótulos em português e validação amigável (o banco valida de novo).
import type { FieldNature, FieldType, TemplateSection } from "../../../supabase/functions/_shared/clinical/template";
import type { TemplateKind, TemplateOrigin } from "@/lib/api/clinicalTemplates";

export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  text: "Texto",
  number: "Número com unidade",
  choice: "Escolha",
  yesno: "Sim ou não",
};

export const NATURE_LABEL: Record<FieldNature, string> = {
  relato: "Relato do paciente ou histórico",
  achado: "Achado do exame",
  hipotese: "Hipótese ou avaliação",
  plano: "Plano ou conduta",
};

export const KIND_LABEL: Record<TemplateKind, string> = { inicial: "Primeira consulta", retorno: "Retorno" };

export const ORIGIN_LABEL: Record<TemplateOrigin, string> = {
  plataforma: "Padrão Vertexa",
  clinica: "Da clínica",
  pessoal: "Meu modelo",
};

export const MAX_SECTIONS = 30;
export const MAX_FIELDS = 40;

export interface DraftField {
  key: string;
  /** Identificador estável: não muda depois de salvo (as chaves do prontuário dependem dele). */
  id: string | null;
  label: string;
  type: FieldType;
  unit: string;
  /** Uma opção por linha. */
  optionsText: string;
  nature: FieldNature;
  reuse: boolean;
}
export interface DraftSection {
  key: string;
  id: string | null;
  title: string;
  fields: DraftField[];
}

let seq = 0;
const uid = () => `k${Date.now().toString(36)}${(seq++).toString(36)}`;

export function newField(): DraftField {
  return { key: uid(), id: null, label: "", type: "text", unit: "", optionsText: "", nature: "relato", reuse: false };
}
export function newSection(): DraftSection {
  return { key: uid(), id: null, title: "", fields: [newField()] };
}

/** Só relato pode ser reaproveitado no retorno. */
export const canReuse = (nature: FieldNature) => nature === "relato";

const DEFAULT_NATURE: Record<string, FieldNature> = {
  exame_fisico: "achado", exames_trazidos: "achado", exames: "achado", avaliacao: "hipotese", conduta: "plano", combinados: "plano", retorno: "plano",
};

export function toDraft(sections: TemplateSection[]): DraftSection[] {
  return sections
    .filter((s) => !s.system)
    .map((s) => ({
      key: uid(),
      id: s.id,
      title: s.title,
      fields: s.fields.map((f) => ({
        key: uid(),
        id: f.id,
        label: f.label,
        type: f.type ?? "text",
        unit: f.unit ?? "",
        optionsText: (f.options ?? []).join("\n"),
        nature: f.nature ?? DEFAULT_NATURE[s.id] ?? "relato",
        reuse: f.reuse === true && (f.nature ?? DEFAULT_NATURE[s.id] ?? "relato") === "relato",
      })),
    }));
}

/** "Doenças e cirurgias" → "doencas_e_cirurgias" (sem acento, a-z, 0-9 e _; começa por letra; até 40). */
export function slugify(text: string): string {
  const base = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const withLetter = /^[a-z]/.test(base) ? base : `c_${base}`;
  return (withLetter || "campo").slice(0, 40).replace(/_+$/g, "") || "campo";
}

function uniqueId(base: string, used: Set<string>): string {
  let id = base;
  let n = 2;
  while (used.has(id)) {
    const suffix = `_${n++}`;
    id = base.slice(0, 40 - suffix.length) + suffix;
  }
  used.add(id);
  return id;
}

export function parseOptions(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split("\n")) {
    const v = line.trim();
    if (v && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

/** Rascunho → conteúdo do modelo. Campo/seção já salvos mantêm o identificador; novos ganham um a partir do nome. */
export function toSections(draft: DraftSection[]): TemplateSection[] {
  const sectionIds = new Set(draft.map((s) => s.id).filter((x): x is string => Boolean(x)));
  return draft.map((s) => {
    const sid = s.id ?? uniqueId(slugify(s.title), sectionIds);
    const fieldIds = new Set(s.fields.map((f) => f.id).filter((x): x is string => Boolean(x)));
    return {
      id: sid,
      title: s.title.trim(),
      fields: s.fields.map((f) => {
        const out: TemplateSection["fields"][number] = {
          id: f.id ?? uniqueId(slugify(f.label), fieldIds),
          label: f.label.trim(),
          type: f.type,
          nature: f.nature,
          reuse: canReuse(f.nature) && f.reuse,
        };
        if (f.type === "number" && f.unit.trim()) out.unit = f.unit.trim();
        if (f.type === "choice") out.options = parseOptions(f.optionsText);
        return out;
      }),
    };
  });
}

/** Problemas que o profissional pode corrigir antes de salvar (texto de tela). Vazio = pode salvar. */
export function validateDraft(name: string, draft: DraftSection[]): string[] {
  const problems: string[] = [];
  if (!name.trim()) problems.push("Dê um nome ao modelo.");
  if (draft.length === 0) problems.push("Adicione ao menos uma seção.");
  if (draft.length > MAX_SECTIONS) problems.push(`Use no máximo ${MAX_SECTIONS} seções.`);
  draft.forEach((s, i) => {
    const where = s.title.trim() ? `Seção “${s.title.trim()}”` : `Seção ${i + 1}`;
    if (!s.title.trim()) problems.push(`${where}: dê um título.`);
    if (s.fields.length === 0) problems.push(`${where}: adicione ao menos um campo.`);
    if (s.fields.length > MAX_FIELDS) problems.push(`${where}: use no máximo ${MAX_FIELDS} campos.`);
    s.fields.forEach((f, j) => {
      const fw = f.label.trim() ? `${where}, campo “${f.label.trim()}”` : `${where}, campo ${j + 1}`;
      if (!f.label.trim()) problems.push(`${fw}: dê um nome.`);
      if (f.type === "choice" && parseOptions(f.optionsText).length < 2) problems.push(`${fw}: informe ao menos 2 opções, uma por linha.`);
      if (f.type === "number" && f.unit.trim().length > 12) problems.push(`${fw}: a unidade pode ter até 12 letras.`);
    });
  });
  const titles = draft.map((s) => s.title.trim().toLowerCase()).filter(Boolean);
  if (new Set(titles).size !== titles.length) problems.push("Há seções com o mesmo título. Dê nomes diferentes.");
  return problems;
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
