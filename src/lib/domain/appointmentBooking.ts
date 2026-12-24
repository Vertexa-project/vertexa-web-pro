// Serviço, valor, pagamento e repetição do compromisso (Quadro #3428, C17). Puro.
import type { AgendaService } from "./agendaOnline";
import type { PaymentMethod, PaymentStatus } from "@/types/db";

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = { pix: "Pix", cartao: "Cartão", dinheiro: "Dinheiro", transferencia: "Transferência", convenio: "Convênio", outro: "Outro" };
export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = { pendente: "A receber", pago: "Pago", isento: "Sem cobrança" };
export const REPEAT_OPTIONS = [30, 60, 90] as const;

/** Mesmo horário do relógio local, N dias depois. */
export function addDaysSameTime(iso: string, days: number): string {
  const d = new Date(iso);
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

/** Preço do serviço no local; sem preço próprio do local, o padrão. */
export const servicePrice = (s: AgendaService | null | undefined, unitId: string | null): number | null =>
  s ? ((unitId ? s.unit_prices?.[unitId] : undefined) ?? s.default_price_cents ?? null) : null;

/** "09:00" + 50 min = "09:50"; passa das 23:00 = nulo. */
export function endAfter(start: string, minutes: number | null | undefined): string | null {
  const m = /^(\d{2}):(\d{2})$/.exec(start);
  if (!m || !minutes) return null;
  const t = Number(m[1]) * 60 + Number(m[2]) + minutes;
  return t > 23 * 60 ? null : `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/** Título em branco: serviço (ou tipo) e o nome do paciente, para a agenda dizer quem é. */
/** Profissional do compromisso novo: o sugerido, se atende; senão o único do serviço ou da clínica; senão ninguém (a pessoa escolhe). */
export function pickAttending(suggested: string | null, attending: readonly { id: string }[], serviceProIds: readonly string[] = []): string | null {
  if (suggested && attending.some((p) => p.id === suggested)) return suggested;
  const forService = serviceProIds.length ? attending.filter((p) => serviceProIds.includes(p.id)) : attending;
  return forService.length === 1 ? forService[0].id : null;
}

export function appointmentTitle(typed: string, service: string | undefined, typeLabel: string, patient: string): string {
  return typed.trim() || (patient ? `${service ?? typeLabel} · ${patient}` : (service ?? ""));
}

/** Novo início mantém a duração; sem início ou término válidos, ou passando das 23:00, o término fica como está. */
export function shiftEnd(oldStart: string, oldEnd: string, start: string): string {
  const min = (t: string) => (/^\d{2}:\d{2}$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : NaN);
  const length = min(oldEnd) - min(oldStart);
  return length > 0 ? (endAfter(start, length) ?? oldEnd) : oldEnd;
}
