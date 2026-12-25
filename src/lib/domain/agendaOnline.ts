// Agenda online (Quadro #2055 · E7) — tipos e regras de apresentação do painel. A autoridade (quem pode, horário livre, conflito) é do servidor.
export interface AgendaSettings {
  self_booking_enabled: boolean; confirm_mode: "auto" | "recepcao"; min_notice_hours: number; max_window_days: number; cancel_notice_hours: number;
  reminder_enabled: boolean; reminder_hours: number; slot_step_min: number;
}
export const DEFAULT_SETTINGS: AgendaSettings = { self_booking_enabled: false, confirm_mode: "recepcao", min_notice_hours: 12, max_window_days: 60, cancel_notice_hours: 24, reminder_enabled: false, reminder_hours: 24, slot_step_min: 30 };
export interface AgendaAccess { can_manage: boolean; is_admin: boolean; professional_id: string | null; can_config_own: boolean; /** Relatórios da agenda (E6): Admin, Gestor, Financeiro e Recepção — quem recebe o aviso do servidor */ can_report?: boolean }
export interface AgendaService { id: string; name: string; category: string; duration_min: number | null; online_enabled: boolean; professional_ids: string[]; default_price_cents?: number; unit_prices?: Record<string, number> }
export interface AgendaPro { id: string; name: string; is_self: boolean; can_config: boolean }
export interface AgendaBand { id?: string; weekday: number; start_time: string; end_time: string; unit_id?: string | null }
export type BlockKind = "ferias" | "folga" | "intervalo" | "feriado" | "outro";
export interface AgendaBlock { id: string; kind: BlockKind; starts_at: string; ends_at: string; note: string | null; clinic_wide: boolean }
export type Period = "manha" | "tarde" | "noite" | "qualquer";
export interface AgendaRequest {
  id: string; patient_id: string; patient_name: string; service_id: string | null; service_name: string | null; professional_id: string | null; professional_name: string | null;
  preferred_days: number[]; preferred_period: Period; note: string | null; reason: "preferencia" | "sem_horario" | "desligado"; status: "aberto" | "marcado" | "recusado" | "cancelado";
  refusal_reason: string | null; appointment_id: string | null; created_at: string; handled_at: string | null; duration_min: number | null;
}

export const WEEKDAYS: { n: number; label: string }[] = [
  { n: 1, label: "Segunda" }, { n: 2, label: "Terça" }, { n: 3, label: "Quarta" }, { n: 4, label: "Quinta" }, { n: 5, label: "Sexta" }, { n: 6, label: "Sábado" }, { n: 7, label: "Domingo" },
];
export const BLOCK_LABEL: Record<BlockKind, string> = { ferias: "Férias", folga: "Folga", intervalo: "Intervalo", feriado: "Feriado da clínica", outro: "Outro" };
export const PERIOD_LABEL: Record<Period, string> = { manha: "Manhã", tarde: "Tarde", noite: "Noite", qualquer: "Tanto faz" };
export const REASON_LABEL: Record<AgendaRequest["reason"], string> = { preferencia: "Pedido do paciente", sem_horario: "Nenhum horário serviu", desligado: "Marcação pelo app desligada" };
export const CONFIRM_LABEL: Record<AgendaSettings["confirm_mode"], string> = { recepcao: "A Recepção confirma (fica “a confirmar”)", auto: "Confirmada direto" };

const TZ = "America/Sao_Paulo";
export function whenBR(iso: string): string {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, weekday: "short", day: "2-digit", month: "2-digit" }).format(d);
  const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${day} às ${hm}`;
}
/** "2026-12-08T10:00" (campo datetime-local, hora de Brasília) → ISO com -03:00. */
export function localToISO(local: string): string { return new Date(`${local}:00-03:00`).toISOString(); }
/** ISO → "AAAA-MM-DDTHH:MM" em Brasília (para o campo datetime-local). */
export function isoToLocal(iso: string): string {
  const p = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
  return p.replace(" ", "T");
}
export const daysText = (days: number[]): string => (days.length === 0 ? "Qualquer dia" : days.map((d) => WEEKDAYS.find((w) => w.n === d)?.label.slice(0, 3)).filter(Boolean).join(", "));

/** Valida as faixas antes de enviar (o servidor valida de novo). Devolve a primeira mensagem de erro ou null.
 *  Faixa sem local vale no local principal: `primaryId` faz as duas formas contarem como o mesmo lugar.
 *  Locais diferentes podem ter o mesmo horário: a consulta marcada em um tira o horário do outro (ag_free_unit). */
export function validateBands(bands: AgendaBand[], primaryId: string | null = null): string | null {
  const place = (b: AgendaBand) => b.unit_id || primaryId || "";
  for (const b of bands) {
    if (!/^\d{2}:\d{2}$/.test(b.start_time) || !/^\d{2}:\d{2}$/.test(b.end_time)) return "Preencha o início e o fim de todas as faixas.";
    if (b.end_time <= b.start_time) return `${WEEKDAYS.find((w) => w.n === b.weekday)?.label}: o fim precisa ser depois do início.`;
  }
  for (let i = 0; i < bands.length; i += 1) for (let j = i + 1; j < bands.length; j += 1) {
    const a = bands[i], c = bands[j];
    if (a.weekday === c.weekday && place(a) === place(c) && a.start_time < c.end_time && c.start_time < a.end_time) return `${WEEKDAYS.find((w) => w.n === a.weekday)?.label}: duas faixas no mesmo local se sobrepõem.`;
  }
  return null;
}

export function agendaErrorText(err: unknown): string {
  const msg = (err as { message?: string } | null)?.message ?? "";
  if (msg.includes("forbidden")) return "Você não tem permissão para isso.";
  if (msg.includes("SLOT_UNAVAILABLE")) return "Esse horário já está ocupado para o profissional. Escolha outro.";
  if (msg.includes("REQUEST_CLOSED")) return "Esse pedido já foi tratado. Atualize a fila.";
  if (msg.includes("REASON_REQUIRED")) return "Escreva o motivo da recusa (o paciente vai ler).";
  if (msg.includes("BANDS_OVERLAP")) return "Há faixas que se sobrepõem no mesmo dia.";
  if (msg.includes("INVALID_BANDS")) return "Confira os horários das faixas.";
  if (msg.includes("PROFESSIONAL_REQUIRED")) return "Para liberar o serviço no app, escolha quem atende.";
  if (msg.includes("INVALID_PROFESSIONAL")) return "Só profissionais da equipe clínica atendem.";
  if (msg.includes("INVALID_DURATION")) return "A duração precisa ficar entre 5 e 480 minutos.";
  if (msg.includes("INVALID_BLOCK")) return "Confira o início e o fim do bloqueio.";
  if (msg.includes("INVALID_APPOINTMENT")) return "Confira o profissional e o horário (precisa ser no futuro).";
  if (msg.includes("INVALID_SETTINGS")) return "Confira os números das regras.";
  if (msg.includes("TOO_EARLY")) return "A falta só pode ser marcada depois do horário da consulta.";
  if (msg.includes("TELE_CANCELED")) return "Consulta cancelada não tem sala de teleconsulta.";
  if (msg.includes("INVALID_VARIABLE")) return "O texto usa uma variável que não existe. Use só as da lista.";
  if (msg.includes("REVIEW_URL")) return "Confira o endereço de avaliação da clínica (começa com https://).";
  if (msg.includes("PIX_KEY")) return "Confira a chave Pix da clínica.";
  if (msg.includes("INVALID_LEAD")) return "A antecedência vai de 1 a 168 horas.";
  if (msg.includes("TEXT_TOO_LONG")) return "O texto está grande demais.";
  if (msg.includes("INVALID_MESSAGES") || msg.includes("INVALID_TEMPLATE")) return "Confira o título e o texto.";
  if (msg.includes("INVALID_CHANNELS")) return "Escolha ao menos um canal.";
  if (msg.includes("NO_RECIPIENT")) return "Essa consulta não tem destinatário (paciente ou solicitante).";
  if (msg.includes("TEMPLATE_NOT_FOUND")) return "Esse modelo não existe mais ou está desativado. Atualize a lista.";
  if (msg.includes("INVALID_SITUATION")) return "Situação inválida.";
  if (msg.includes("APPOINTMENT_NOT_FOUND")) return "Essa consulta não existe mais. Atualize a agenda.";
  if (msg.includes("WAITLIST_CLOSED")) return "Esse item da lista já foi marcado.";
  if (msg.includes("WAITLIST_NOT_FOUND")) return "Esse item não está mais na lista. Atualize a página.";
  if (msg.includes("INVALID_WAITLIST")) return "Confira o paciente, o serviço, o local e os dias.";
  if (msg.includes("NAME_REQUIRED")) return "Informe o nome do local.";
  if (msg.includes("PRIMARY_UNIT")) return "O local principal não pode ser desativado.";
  if (msg.includes("INVALID_LOCATION") || msg.includes("INVALID_NOTICE")) return "O texto está grande demais.";
  if (msg.includes("INVALID_UNIT")) return "Esse local não é desta clínica.";
  if (msg.includes("duplicate key") || (err as { code?: string } | null)?.code === "23505") return "Já existe um registro igual. Confira o nome ou a lista.";
  return "Não foi possível salvar agora. Tente de novo.";
}

export interface AgendaTab { to: string; label: string; count?: number }

/** Abas que cada perfil enxerga: calendário para todos que acessam a agenda; pedidos só para quem opera a agenda; disponibilidade para quem opera ou atende. */
export function agendaTabsFor(a: { can_manage: boolean; can_config_own: boolean; can_report?: boolean } | undefined, openRequests: number): AgendaTab[] {
  const tabs: AgendaTab[] = [{ to: "/agenda", label: "Agenda" }];
  if (a?.can_manage) tabs.push({ to: "/agenda/pedidos", label: "Pedidos de agendamento", count: openRequests });
  if (a?.can_manage || a?.can_config_own) tabs.push({ to: "/agenda/espera", label: "Lista de espera" });
  if (a?.can_manage || a?.can_config_own) tabs.push({ to: "/agenda/disponibilidade", label: "Disponibilidade" });
  if (a?.can_manage) tabs.push({ to: "/agenda/locais", label: "Locais" });
  if (a?.can_manage) tabs.push({ to: "/agenda/mensagens", label: "Mensagens automáticas" });
  if (a?.can_report) tabs.push({ to: "/agenda/relatorios", label: "Relatórios" });
  return tabs;
}
