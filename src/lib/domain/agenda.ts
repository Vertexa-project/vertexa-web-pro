import type { AppointmentSituation, AppointmentStatus, AppointmentType } from "@/types/db";

/**
 * Metadados das legendas do calendário (Sessão 12) — fonte única de rótulo + cor por TIPO e por
 * STATUS. As cores (HSL) espelham os tokens do tema (info/success/primary/muted/destructive) + um
 * rosa de marca p/ "previsão de retorno". Usadas inline nas legendas (à prova de purge do Tailwind)
 * e mantidas em sincronia com as classes .fc-evt-* de src/index.css (`className` abaixo).
 */
export const TYPE_META: Record<AppointmentType, { label: string; color: string; className: string }> = {
  consulta: { label: "Consulta", color: "hsl(207 90% 54%)", className: "fc-evt-consulta" },
  retorno: { label: "Retorno", color: "hsl(142 71% 45%)", className: "fc-evt-retorno" },
  previsao_retorno: { label: "Previsão de retorno", color: "hsl(330 81% 60%)", className: "fc-evt-previsao" },
  outros: { label: "Outros", color: "hsl(28 7% 42%)", className: "fc-evt-outros" },
};

/** Fonte fixa "google" (não é um AppointmentType) — laranja, read-only. */
export const GOOGLE_META = { label: "Google Agenda", color: "hsl(24 95% 53%)", className: "fc-evt-google" } as const;

// Status = barra de acento à ESQUERDA do evento (canal visual separado da cor de TIPO no
// preenchimento, p/ não colidir). 'desmarcado' ainda recebe risco + fundo esmaecido (ver index.css).
export const STATUS_META: Record<AppointmentStatus, { label: string; color: string; className: string }> = {
  confirmado: { label: "Confirmado", color: "hsl(142 71% 45%)", className: "fc-evt-st-confirmado" },
  pendente: { label: "Pendente", color: "hsl(45 93% 47%)", className: "fc-evt-st-pendente" },
  desmarcado: { label: "Desmarcado", color: "hsl(0 72% 51%)", className: "fc-evt-st-desmarcado" },
};

export const TYPE_LEGEND = (Object.keys(TYPE_META) as AppointmentType[]).map((k) => ({
  key: k,
  ...TYPE_META[k],
}));

export const STATUS_LEGEND = (Object.keys(STATUS_META) as AppointmentStatus[]).map((k) => ({
  key: k,
  ...STATUS_META[k],
}));

// ───────── Situação da consulta (Quadro #2570 · E2) — como na Doctoralia. O texto é o que a equipe lê; a cor nunca é o único sinal.
export const SITUATION_ORDER: AppointmentSituation[] = ["agendada", "confirmada", "em_consulta", "realizada", "faltou", "cancelada_profissional", "cancelada_paciente"];

export const SITUATION_META: Record<AppointmentSituation, { label: string; action: string; color: string; className: string; tone: "muted" | "success" | "warning" | "destructive" | "info" | "primary" }> = {
  agendada: { label: "Agendada", action: "Voltar para agendada", color: "hsl(45 93% 47%)", className: "fc-evt-sit-agendada", tone: "warning" },
  confirmada: { label: "Confirmada", action: "Confirmar", color: "hsl(142 71% 45%)", className: "fc-evt-sit-confirmada", tone: "success" },
  em_consulta: { label: "Em consulta", action: "Iniciar consulta", color: "hsl(207 90% 54%)", className: "fc-evt-sit-em_consulta", tone: "info" },
  realizada: { label: "Realizada", action: "Marcar como realizada", color: "hsl(173 58% 36%)", className: "fc-evt-sit-realizada", tone: "success" },
  faltou: { label: "Faltou", action: "Marcar falta", color: "hsl(262 52% 47%)", className: "fc-evt-sit-faltou", tone: "primary" },
  cancelada_profissional: { label: "Cancelada pela profissional", action: "Cancelar (pela profissional)", color: "hsl(0 72% 51%)", className: "fc-evt-sit-cancelada", tone: "destructive" },
  cancelada_paciente: { label: "Cancelada pelo paciente", action: "Cancelada pelo paciente", color: "hsl(350 65% 40%)", className: "fc-evt-sit-cancelada", tone: "destructive" },
};

export const SITUATION_LEGEND = SITUATION_ORDER.map((k) => ({ key: k as string, ...SITUATION_META[k] }));

/** Situação de uma consulta; linhas antigas sem a coluna caem no mapa do status (confirmado→confirmada, pendente→agendada, desmarcado→cancelada). */
export function situationOf(a: { situation?: AppointmentSituation | null; status?: AppointmentStatus | null; canceled_by?: string | null }): AppointmentSituation {
  if (a.situation && a.situation in SITUATION_META) return a.situation;
  if (a.status === "pendente") return "agendada";
  if (a.status === "desmarcado") return a.canceled_by === "paciente" ? "cancelada_paciente" : "cancelada_profissional";
  return "confirmada";
}

export const isCanceledSituation = (s: AppointmentSituation): boolean => s === "cancelada_profissional" || s === "cancelada_paciente";

/** Botões de mudança de situação: todas menos a atual; "Faltou" só depois do horário da consulta (o banco confere de novo). */
export function situationOptions(current: AppointmentSituation, startsAtISO: string, now: Date = new Date()): AppointmentSituation[] {
  const started = new Date(startsAtISO).getTime() <= now.getTime();
  return SITUATION_ORDER.filter((s) => s !== current && (s !== "faltou" || started));
}

/** Liberou horário (cancelamento ou falta): é quando a lista de espera aparece. */
export const freesSlot = (s: AppointmentSituation): boolean => isCanceledSituation(s) || s === "faltou";
