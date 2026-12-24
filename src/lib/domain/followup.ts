// Acompanhamento de pacientes (Quadro #3428, C19 e C20): nomes, ordem e textos de erro. A situação é calculada no servidor.
export const SITUATIONS = [
  { key: "sem_resposta", label: "Sem resposta", tone: "destructive" },
  { key: "retorno_vencido", label: "Retorno vencido", tone: "destructive" },
  { key: "sem_exame", label: "Sem exame", tone: "warning" },
  { key: "exame_pendente", label: "Exame pendente", tone: "warning" },
  { key: "retorno_a_vencer", label: "Retorno a vencer", tone: "warning" },
  { key: "inativo", label: "Inativo", tone: "muted" },
  { key: "em_dia", label: "Em dia", tone: "success" },
  { key: "sem_consulta", label: "Sem consulta ainda", tone: "outline" },
  { key: "encerrado", label: "Encerrado", tone: "muted" },
] as const;
export type Situation = (typeof SITUATIONS)[number]["key"];
export const situationInfo = (key: string) => SITUATIONS.find((s) => s.key === key) ?? SITUATIONS[6];

export const STEP_LABEL: Record<string, string> = {
  d1: "Resumo depois da consulta", d7: "Lembrete dos exames", d15: "Como está indo", d30: "Exame não entregue", d45: "Aviso de exame à equipe",
  r_7: "Retorno chegando", r0: "Dia do retorno", r15: "Convite para remarcar", r30: "Última tentativa", r180: "Reativação",
  t_treino: "Sem registro de treino", t_dose: "Marcação em aberto",
};
export const CHANNEL_TEXT: Record<string, string> = { app: "App", email: "E-mail", sem_canal: "Sem canal" };
export const ANSWER_LABEL: Record<string, string> = { bem: "Bem", mais_ou_menos: "Mais ou menos", com_dificuldade: "Com dificuldade" };
export const ALERT_LABEL: Record<string, string> = {
  dificuldade: "Respondeu que está com dificuldade",
  exame_nao_chegou: "Exame não chegou em 45 dias",
  sem_resposta: "Não respondeu à última tentativa. Entre em contato",
  dose: "Duas marcações seguidas em aberto",
  vri: "Registros no app caíram nas últimas 2 semanas",
  exame_sem_analise: "Exame recebido há 3 dias sem análise",
};

/** "AAAA-MM-DD" ou ISO para dd/mm/aaaa (dia de Brasília). */
export function dayBr(v: string | null | undefined): string {
  if (!v) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v.split("-").reverse().join("/");
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(new Date(v));
}

const ERRORS: [string, string][] = [
  ["WEEKLY_LIMIT", "Este paciente já recebeu 2 mensagens nos últimos 7 dias. Tente outro dia."],
  ["OUT_OF_WINDOW", "O envio só acontece das 8h às 20h (horário de Brasília)."],
  ["NO_CHANNEL", "Sem canal: o paciente não usa o app e o e-mail não está disponível."],
  ["PATIENT_OPTED_OUT", "O paciente pediu para parar. Só ele pode voltar a aceitar."],
  ["OPTED_OUT", "O paciente pediu para não receber mensagens."],
  ["CLINICAL_TERM", "Tire do texto o que é dado de saúde: doença, exame com valor, resultado, remédio ou dose."],
  ["INVALID_VARIABLE", "Use só {nome}, {data}, {clinica} e {link}."],
  ["LINK_NOT_ALLOWED", "Não escreva endereço de site no texto. Use {link}."],
  ["TEXT_TOO_LONG", "Texto grande demais: assunto até 120 letras e mensagem até 500."],
  ["INVALID_DAYS", "Preencha os dias de cada passo, de 1 a 365. Só o dia do retorno aceita 0."],
  ["CLINICAL_REQUIRED", "Só quem tem acesso clínico pode fazer isto."],
  ["FORBIDDEN", "Você não tem acesso a isto."],
];
export function followupErrorText(e: unknown): string {
  const msg = typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  return ERRORS.find(([k]) => msg.includes(k))?.[1] ?? "Não foi possível concluir. Tente de novo.";
}
