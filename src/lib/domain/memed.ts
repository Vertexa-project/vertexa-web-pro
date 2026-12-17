// Quadro #2569 — Memed: textos e regras de tela (sem rede). O servidor (edge function memed-prescriber + RPCs) é a autoridade.
export const MEMED_MISSING_LABEL: Record<string, string> = {
  cpf: "CPF", birth_date: "data de nascimento", council_uf: "UF do conselho", registry_number: "número do registro (CRM etc.)",
  council: "conselho profissional (ex.: CRM-SP 123456)", full_name: "nome completo (nome e sobrenome)",
};
/** Campos que o próprio profissional preenche no cartão «Seus dados na Memed»; o resto vem do cadastro (nome, registro). */
export const MEMED_FORM_FIELDS = ["cpf", "birth_date", "council_uf"] as const;

export class MemedApiError extends Error {
  constructor(public readonly code: string, public readonly missing: string[] = [], public readonly detail = "") { super(code); }
}

const TEXT: Record<string, string> = {
  forbidden: "Você não tem acesso clínico a este paciente.",
  registro_obrigatorio: "Cadastre seu conselho/registro (CRM etc.) em Configurações > Modelos de documento > Seus dados nos documentos.",
  memed_desligada: "A Memed não está ligada nesta clínica.",
  memed_nao_configurado: "A Memed ainda não foi configurada neste ambiente. Avise o suporte.",
  memed_chave_invalida: "A Memed recusou as chaves de acesso. Avise o suporte.",
  memed_indisponivel: "A Memed não respondeu agora. Tente de novo em instantes.",
  prescritor_inativo: "Seu cadastro na Memed está inativo. Fale com o suporte da Memed.",
  conselho_nao_permitido: "Seu conselho profissional não está liberado para prescrever pela Memed nesta clínica.",
  prescricao_nao_confirmada: "A Memed não confirmou essa prescrição para o seu usuário. Ela não foi registrada.",
  registro_falhou: "Não foi possível registrar a prescrição no prontuário.",
  script_load: "Não foi possível carregar a Memed. Verifique a conexão e se algum bloqueador de anúncios está ativo, e tente de novo.",
  script_init: "A Memed demorou para iniciar. Tente de novo em instantes.",
  other_user: "A Memed já foi aberta com outro usuário neste navegador. Recarregue a página para trocar.",
};
export function memedErrorMessage(e: unknown): string {
  if (e instanceof MemedApiError) {
    if (e.code === "perfil_incompleto") return `Complete seu perfil para prescrever pela Memed: falta ${e.missing.map((m) => MEMED_MISSING_LABEL[m] ?? m).join(", ")}.`;
    if (e.code === "memed_recusou") return `A Memed recusou o cadastro do prescritor${e.detail ? `: ${e.detail}` : "."}`;
    return TEXT[e.code] ?? "Não foi possível falar com a Memed. Tente novamente.";
  }
  return "Não foi possível falar com a Memed. Tente novamente.";
}

/** Só o que o próprio profissional pode completar na tela (o nome e o registro vêm do cadastro). */
export const missingInForm = (missing: string[]): string[] => missing.filter((m) => (MEMED_FORM_FIELDS as readonly string[]).includes(m));
export function memedProfileErrorMessage(e: unknown): string {
  const m = (e as { message?: string } | null)?.message ?? "";
  if (m.includes("CPF_INVALID")) return "CPF inválido. Confira os 11 números.";
  if (m.includes("UF_INVALID")) return "UF inválida. Use a sigla do estado (ex.: SP).";
  if (m.includes("BIRTH_INVALID")) return "Data de nascimento inválida.";
  return "Não foi possível salvar. Tente novamente.";
}
