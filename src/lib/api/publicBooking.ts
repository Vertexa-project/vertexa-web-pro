// Página pública de agendamento (Quadro #2570 · E3). As três chamadas do anônimo (pb_*) são as ÚNICAS que não exigem login; o painel usa as ag_public_*.
import { supabase } from "@/lib/supabase";
import type { PublicBooking, PublicPage, PublicPageAdmin, PublicRequest, PublicSlot } from "@/lib/domain/publicBooking";

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const getPublicPage = (slug: string) => rpc<PublicPage>("pb_get", { p_slug: slug });
export const getPublicSlots = (slug: string, serviceId: string, unitId: string, from: string, to: string) =>
  rpc<PublicSlot[] | null>("pb_slots", { p_slug: slug, p_service: serviceId, p_unit: unitId, p_from: from, p_to: to }).then((r) => r ?? []);
export interface PublicBookInput { slug: string; serviceId: string; unitId: string; startsAt: string; name: string; phone: string; email: string; birthISO: string; acceptNotice: boolean; key: string; website: string }
export const bookPublic = (i: PublicBookInput) =>
  rpc<PublicBooking>("pb_book", {
    p_slug: i.slug, p_service: i.serviceId, p_unit: i.unitId, p_starts_at: i.startsAt, p_name: i.name.trim(), p_phone: i.phone.trim(), p_email: i.email.trim(), p_birth: i.birthISO,
    p_accept_notice: i.acceptNotice, p_idem_key: i.key, p_website: i.website || null,
  });

export const getPublicPageAdmin = (clinicId: string) => rpc<PublicPageAdmin>("ag_public_page_get", { p_clinic: clinicId });
export const setPublicPageAdmin = (clinicId: string, enabled: boolean, slug: string | null) => rpc<{ enabled: boolean; slug: string }>("ag_public_page_set", { p_clinic: clinicId, p_enabled: enabled, p_slug: slug });
export const getPublicRequest = (appointmentId: string) => rpc<PublicRequest | null>("ag_public_request_get", { p_appointment: appointmentId });
export const setPublicRequest = (appointmentId: string, status: PublicRequest["status"], patientId: string | null) =>
  rpc<{ status: string; patient_id: string | null; appointment_canceled?: boolean }>("ag_public_request_set", { p_appointment: appointmentId, p_status: status, p_patient: patientId });
