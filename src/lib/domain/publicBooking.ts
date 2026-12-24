// Página pública de agendamento (Quadro #2570 · E3): regras de apresentação e validação do formulário. A autoridade (horário livre, limite, ligação ao paciente) é do servidor.
export interface PublicUnit { id: string; name: string; address: string | null; is_telemedicine: boolean; notice: string | null }
export interface PublicService { id: string; name: string; duration_min: number }
export interface PublicPage {
  available: boolean;
  clinic?: { name: string; logo_path?: string | null; color?: string | null };
  /** Quem atende online: nome, tipo e registro no conselho. */
  professionals?: Array<{ name: string; type: string; registry: string | null }>;
  review_url?: string | null;
  notice?: string | null;
  rules?: { min_notice_hours: number; max_window_days: number };
  units?: PublicUnit[];
  services?: PublicService[];
}
export interface PublicSlot { starts_at: string; ends_at: string; unit_id: string }
export interface PublicBooking {
  id: string; starts_at: string; ends_at?: string; service_name: string | null; unit_name: string | null; unit_address?: string | null; is_telemedicine?: boolean; notice_accepted?: boolean;
  replay?: boolean; honeypot?: boolean;
}
export interface PublicPageAdmin { can_edit: boolean; enabled: boolean; slug: string | null; suggested_slug: string; clinic_name: string; online_services: number; online_locations: number }
export interface PublicRequest { id: string; name: string; phone: string; email: string; birth_date: string; status: "novo" | "cadastrado" | "descartado"; linked_existing: boolean; patient_id: string | null; patient_name: string | null; created_at: string }
export interface RequesterForm { name: string; phone: string; email: string; birth: string; accept: boolean }

/** Fuso das regras de horário do servidor (a grade de atendimento é em Brasília). */
export const PUBLIC_TZ = "America/Sao_Paulo";
export const PUBLIC_WINDOW_DAYS = 14;

export function slugify(name: string): string {
  const base = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);
  return base.length >= 3 ? base : base ? `clinica-${base}` : "";
}
export const isValidSlug = (s: string): boolean => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s) && s.length >= 3 && s.length <= 60;
/** Mantém só o que o endereço aceita enquanto a pessoa digita (minúsculas, números e hífen). */
export const cleanSlugInput = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-{2,}/g, "-");
export const publicLink = (origin: string, slug: string): string => `${origin.replace(/\/+$/, "")}/agendar/${slug}`;

/** Celular só com dígitos, sem o 55 do país; 10 ou 11 dígitos, senão null (a mesma regra do servidor). */
export function phoneKey(p: string): string | null {
  const d = p.replace(/\D/g, "");
  if (d.length === 12 || d.length === 13) return d.startsWith("55") ? d.slice(2) : null;
  return d.length === 10 || d.length === 11 ? d : null;
}
/** Máscara (11) 91234-5678 enquanto digita. */
export function maskPhone(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}
export const isValidEmail = (e: string): boolean => e.trim().length <= 120 && /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(e.trim());
export const isValidName = (n: string): boolean => { const t = n.trim().replace(/\s+/g, " "); return t.length >= 3 && t.length <= 120 && /\S+\s+\S+/.test(t); };
/** Máscara dd/mm/aaaa enquanto digita. */
export function maskBirth(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}
/** "17/05/1990" → "1990-05-17"; data que não existe ou fora de 1900..hoje → null. */
export function birthToISO(br: string, today: Date = new Date()): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(br.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || y < 1900) return null;
  if (dt.getTime() > Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export type RequesterErrors = Partial<Record<"name" | "phone" | "email" | "birth" | "accept", string>>;
/** Erros do formulário (vazio = pode enviar). `needsAccept` = há orientação do local ou da clínica. */
export function validateRequester(f: RequesterForm, needsAccept: boolean): RequesterErrors {
  const e: RequesterErrors = {};
  if (!isValidName(f.name)) e.name = "Informe nome e sobrenome.";
  if (!phoneKey(f.phone)) e.phone = "Informe o celular com DDD.";
  if (!isValidEmail(f.email)) e.email = "Informe um e-mail válido.";
  if (!birthToISO(f.birth)) e.birth = "Informe a data de nascimento (dd/mm/aaaa).";
  if (needsAccept && !f.accept) e.accept = "Leia e aceite as orientações para continuar.";
  return e;
}

const tzParts = (iso: string, opts: Intl.DateTimeFormatOptions, locale: string) => new Intl.DateTimeFormat(locale, { timeZone: PUBLIC_TZ, ...opts }).format(new Date(iso));
/** Dia do horário em Brasília: "2026-12-15". */
export const slotDay = (iso: string): string => tzParts(iso, { year: "numeric", month: "2-digit", day: "2-digit" }, "sv-SE");
/** "09:30". */
export const slotTime = (iso: string): string => tzParts(iso, { hour: "2-digit", minute: "2-digit", hour12: false }, "pt-BR");
/** "terça-feira, 15 de dezembro". */
export const dayLabel = (day: string): string => new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${day}T12:00:00Z`));
/** "ter, 15/12" (botão do dia). */
export const dayShort = (day: string): string => new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit" }).format(new Date(`${day}T12:00:00Z`)).replace(".", "");
/** "ter, 15/12 às 09:30". */
export const whenLabel = (iso: string): string => `${tzParts(iso, { weekday: "short", day: "2-digit", month: "2-digit" }, "pt-BR")} às ${slotTime(iso)}`;

/** Agrupa os horários por dia (Brasília), em ordem; cada dia com seus horários em ordem. */
export function groupSlotsByDay(slots: PublicSlot[]): { day: string; slots: PublicSlot[] }[] {
  const map = new Map<string, PublicSlot[]>();
  for (const s of [...slots].sort((a, b) => a.starts_at.localeCompare(b.starts_at))) {
    const k = slotDay(s.starts_at);
    map.set(k, [...(map.get(k) ?? []), s]);
  }
  return [...map.entries()].map(([day, list]) => ({ day, slots: list }));
}

/** Hoje em Brasília, "AAAA-MM-DD", somado de n dias. */
export function brtDayPlus(n: number, now: Date = new Date()): string {
  const base = new Date(`${slotDay(now.toISOString())}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + n);
  return base.toISOString().slice(0, 10);
}

export const newIdemKey = (): string => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`);

export function publicBookingErrorText(err: unknown): string {
  const msg = (err as { message?: string } | null)?.message ?? "";
  if (msg.includes("SLOT_UNAVAILABLE")) return "Esse horário acabou de ser ocupado. Escolha outro horário.";
  if (msg.includes("PAGE_OFF")) return "O agendamento online não está disponível agora. Entre em contato com a clínica.";
  if (msg.includes("RATE_LIMITED")) return "Recebemos muitos pedidos seus em pouco tempo. Tente de novo mais tarde ou fale com a clínica.";
  if (msg.includes("TOO_MANY_BOOKINGS")) return "Você já tem consultas em aberto por esta página. Fale com a clínica para marcar outra.";
  if (msg.includes("NOTICE_REQUIRED")) return "Leia e aceite as orientações para continuar.";
  if (msg.includes("INVALID_NAME")) return "Informe nome e sobrenome.";
  if (msg.includes("INVALID_PHONE")) return "Informe o celular com DDD.";
  if (msg.includes("INVALID_EMAIL")) return "Informe um e-mail válido.";
  if (msg.includes("INVALID_BIRTH")) return "Confira a data de nascimento.";
  if (msg.includes("UNIT_UNAVAILABLE") || msg.includes("SERVICE_UNAVAILABLE")) return "Esse local ou serviço não está mais disponível. Recarregue a página.";
  return "Não foi possível agendar agora. Tente novamente em instantes.";
}

export function publicPageAdminErrorText(err: unknown): string {
  const msg = (err as { message?: string } | null)?.message ?? "";
  if (msg.includes("SLUG_TAKEN")) return "Esse endereço já está em uso por outra clínica. Escolha outro.";
  if (msg.includes("INVALID_SLUG")) return "Use de 3 a 60 letras minúsculas, números e hífens (sem espaços nem acentos).";
  if (msg.includes("forbidden")) return "Só o administrador ou o gestor mudam a página pública.";
  return "Não foi possível salvar agora. Tente novamente.";
}
