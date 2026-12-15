// Novidades do app (Quadro #3017, Entrega 4) — regras PURAS dos avisos que a clínica publica para os pacientes.
// A AUTORIDADE é do servidor (RLS de public.clinic_announcements, limites no CHECK); aqui só se decide o que MOSTRAR e se corrige antes de enviar.
import { hasClinicalAccess } from "@/lib/domain/vertexaAi";

export const TITLE_MAX = 120;
export const BODY_MAX = 2000;

/** Mesma regra do mural e das Expedições: admin da clínica, gestor ou profissional clínico. Recepção, Financeiro e Estoque (sozinhos) não publicam. */
export function canManageNovidades(isClinicAdmin: boolean, staffRoles: string[]): boolean {
  return hasClinicalAccess(isClinicAdmin, staffRoles);
}

export interface AnnouncementInput { title: string; body: string; pinned: boolean }
export interface AnnouncementRow {
  id: string; clinic_id: string; title: string; body: string; pinned: boolean;
  published_at: string; archived_at: string | null; created_at: string; updated_at: string;
}

export function validateAnnouncement(v: AnnouncementInput): Partial<Record<"title" | "body", string>> {
  const e: Partial<Record<"title" | "body", string>> = {};
  const t = v.title.trim();
  const b = v.body.trim();
  if (t.length === 0) e.title = "Escreva um título.";
  else if (t.length > TITLE_MAX) e.title = `O título pode ter até ${TITLE_MAX} caracteres.`;
  if (b.length === 0) e.body = "Escreva o aviso.";
  else if (b.length > BODY_MAX) e.body = `O aviso pode ter até ${BODY_MAX} caracteres.`;
  return e;
}

export interface AnnouncementCounts { published: number; pinned: number; archived: number; scheduled: number }
/** Contagem para o topo da tela. «Publicado» = aparece agora para o paciente (não arquivado, já no horário). */
export function countAnnouncements(rows: AnnouncementRow[], now: Date = new Date()): AnnouncementCounts {
  const c: AnnouncementCounts = { published: 0, pinned: 0, archived: 0, scheduled: 0 };
  for (const r of rows) {
    if (r.archived_at) c.archived += 1;
    else if (Date.parse(r.published_at) > now.getTime()) c.scheduled += 1;
    else { c.published += 1; if (r.pinned) c.pinned += 1; }
  }
  return c;
}

export function countsText(c: AnnouncementCounts): string {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const parts = [plural(c.published, "publicado", "publicados")];
  if (c.pinned > 0) parts.push(plural(c.pinned, "fixado", "fixados"));
  if (c.scheduled > 0) parts.push(plural(c.scheduled, "agendado", "agendados"));
  parts.push(plural(c.archived, "arquivado", "arquivados"));
  return parts.join(" · ");
}

/** Ordem do app: fixados primeiro, depois os mais novos. Arquivados vão para o fim, também do mais novo para o mais velho. */
export function sortAnnouncements(rows: AnnouncementRow[]): AnnouncementRow[] {
  const rank = (r: AnnouncementRow) => (r.archived_at ? 2 : r.pinned ? 0 : 1);
  return [...rows].sort((a, b) => rank(a) - rank(b) || Date.parse(b.published_at) - Date.parse(a.published_at) || a.id.localeCompare(b.id));
}

export function announcementError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code;
  if (code === "42501") return "Você não tem permissão para publicar avisos desta clínica.";
  if (code === "23514") return `Confira os limites: título até ${TITLE_MAX} e aviso até ${BODY_MAX} caracteres.`;
  return "Não foi possível concluir agora. Tente de novo.";
}
