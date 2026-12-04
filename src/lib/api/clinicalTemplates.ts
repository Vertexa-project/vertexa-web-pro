// Modelos de prontuário (Entrega 5): camada de dados. Tudo por RPC (security definer); as telas não chamam o Supabase direto.
import { supabase } from "@/lib/supabase";
import type { TemplateSection } from "../../../supabase/functions/_shared/clinical/template";

export type TemplateKind = "inicial" | "retorno";
export type TemplateScope = "institutional" | "personal";
/** plataforma = Padrão Vertexa (só leitura), clinica = institucional da clínica, pessoal = do profissional. */
export type TemplateOrigin = "plataforma" | "clinica" | "pessoal";

export interface TemplateRow {
  id: string;
  origin: TemplateOrigin;
  scope: TemplateScope;
  name: string;
  description: string | null;
  discipline: string | null;
  kind: TemplateKind;
  version: number;
  is_default: boolean;
  archived_at: string | null;
  owner_name: string | null;
  used_count: number;
  updated_at: string;
  can_edit: boolean;
  sections: TemplateSection[];
}

export interface TemplateVersionRow {
  version: number;
  name: string;
  changed_at: string;
  changed_by_name: string | null;
  sections: TemplateSection[];
}

export interface SaveTemplateInput {
  id: string | null;
  scope: TemplateScope;
  name: string;
  description: string;
  discipline: string | null;
  kind: TemplateKind;
  sections: TemplateSection[];
}

export interface StartOptionTemplate {
  id: string;
  name: string;
  description: string | null;
  origin: TemplateOrigin;
  discipline: string | null;
  kind: TemplateKind;
  version: number;
  is_default: boolean;
  reusable_labels: string[];
}

export interface StartOptions {
  suggested_kind: TemplateKind;
  last: { id: string; finalized_at: string; professional_name: string | null } | null;
  disciplines: string[];
  defaults: { inicial: string | null; retorno: string | null };
  templates: StartOptionTemplate[];
}

export interface StartEncounterChoice {
  templateId?: string | null;
  kind?: TemplateKind | null;
  blank?: boolean;
  reuse?: boolean;
}

const HINT_TEXT: Record<string, string> = {
  SECTIONS_COUNT: "O modelo precisa de 1 a 30 seções.",
  SECTION_ID: "Uma seção ficou sem identificação válida. Tente renomear a seção.",
  SECTION_DUP: "Há duas seções iguais. Dê nomes diferentes.",
  SECTION_TITLE: "Toda seção precisa de um título (até 80 letras).",
  SECTION_SYSTEM: "Essa seção é só do sistema e não pode ser criada.",
  FIELDS_COUNT: "Cada seção precisa de 1 a 40 campos.",
  FIELD_ID: "Um campo ficou sem identificação válida. Tente renomear o campo.",
  FIELD_DUP: "Há dois campos iguais na mesma seção. Dê nomes diferentes.",
  FIELD_LABEL: "Todo campo precisa de um nome (até 120 letras).",
  FIELD_TYPE: "O tipo do campo não é válido.",
  FIELD_NATURE: "A natureza do campo não é válida.",
  FIELD_UNIT: "Só campo de número tem unidade (até 12 letras).",
  FIELD_OPTIONS: "Campo de escolha precisa de 2 a 12 opções diferentes.",
  REUSE_ONLY_RELATO: "Só o que o paciente relata pode ser reaproveitado. Achado, hipótese e conduta nunca voltam.",
  REUSE_TYPE: "Valor inválido em “reaproveitar”.",
};

const CODE_TEXT: Record<string, string> = {
  FORBIDDEN: "Você não tem permissão para isso.",
  NOT_FOUND: "Esse modelo não está disponível para você.",
  PLATFORM_READONLY: "O modelo da Vertexa não pode ser alterado. Duplique para criar o seu.",
  TEMPLATE_IN_USE: "Esse modelo já foi usado em atendimentos. Arquive em vez de apagar.",
  TEMPLATE_ARCHIVED: "Esse modelo está arquivado. Desarquive para continuar.",
  TEMPLATE_NOT_FOUND: "Não encontramos um modelo disponível para abrir o atendimento.",
  INVALID_NAME: "Dê um nome ao modelo (até 80 letras).",
  INVALID_DESCRIPTION: "A descrição pode ter até 300 letras.",
  INVALID_KIND: "Escolha se é primeira consulta ou retorno.",
  INVALID_DISCIPLINE: "Escolha uma especialidade da lista.",
  INVALID_SCOPE: "Escolha se o modelo é seu ou da clínica.",
  REUSE_ONLY_RETURN: "Só dá para reaproveitar a consulta anterior em um retorno com modelo.",
};

/** Texto de tela para o erro do banco (dica específica antes do código geral). */
export function templateErrorMessage(e: unknown): string {
  const err = e as { message?: string; hint?: string; details?: string } | null;
  const hint = err?.hint ?? "";
  if (HINT_TEXT[hint]) return HINT_TEXT[hint];
  const raw = `${err?.message ?? ""} ${hint}`;
  for (const [code, text] of Object.entries(CODE_TEXT)) if (raw.includes(code)) return text;
  return "Não foi possível concluir. Tente novamente.";
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const listTemplates = (includeArchived: boolean) =>
  rpc<TemplateRow[]>("clinical_template_list", { p_include_archived: includeArchived });

export const saveTemplate = (i: SaveTemplateInput) =>
  rpc<string>("clinical_template_save", {
    p_id: i.id,
    p_scope: i.scope,
    p_name: i.name,
    p_description: i.description,
    p_discipline: i.discipline,
    p_kind: i.kind,
    p_sections: i.sections,
  });

export const duplicateTemplate = (id: string, scope: TemplateScope, name?: string) =>
  rpc<string>("clinical_template_duplicate", { p_id: id, p_scope: scope, p_name: name ?? null });

export const archiveTemplate = (id: string, archived: boolean) => rpc<void>("clinical_template_archive", { p_id: id, p_archived: archived });
export const deleteTemplate = (id: string) => rpc<void>("clinical_template_delete", { p_id: id });
export const setDefaultTemplate = (id: string, isDefault: boolean) => rpc<void>("clinical_template_set_default", { p_id: id, p_default: isDefault });
export const listTemplateVersions = (id: string) => rpc<TemplateVersionRow[]>("clinical_template_versions", { p_id: id });
export const getStartOptions = (patientId: string) => rpc<StartOptions>("clinical_start_options", { p_patient: patientId });
