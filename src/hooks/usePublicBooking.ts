import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { bookPublic, getPublicPage, getPublicPageAdmin, getPublicRequest, getPublicSlots, setPublicPageAdmin, setPublicRequest } from "@/lib/api/publicBooking";
import type { PublicRequest } from "@/lib/domain/publicBooking";

export const usePublicPage = (slug: string) => useQuery({ queryKey: ["publicBooking", slug], queryFn: () => getPublicPage(slug), staleTime: 60_000, retry: 1 });

export const usePublicSlots = (slug: string, serviceId: string | null, unitId: string | null, from: string, to: string) =>
  useQuery({ queryKey: ["publicBooking", slug, "slots", serviceId, unitId, from, to], queryFn: () => getPublicSlots(slug, serviceId as string, unitId as string, from, to), enabled: Boolean(serviceId && unitId), staleTime: 15_000 });

export const usePublicBook = () => useMutation({ mutationFn: bookPublic });

export const usePublicPageAdmin = (clinicId: string | null | undefined) =>
  useQuery({ queryKey: ["publicBookingAdmin", clinicId ?? "none"], queryFn: () => getPublicPageAdmin(clinicId as string), enabled: Boolean(clinicId), staleTime: 30_000 });

export function usePublicPageAdminSave(clinicId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { enabled: boolean; slug: string | null }) => setPublicPageAdmin(clinicId, v.enabled, v.slug),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["publicBookingAdmin", clinicId] }); },
  });
}

export const usePublicRequest = (appointmentId: string | null | undefined, enabled: boolean) =>
  useQuery({ queryKey: ["publicRequest", appointmentId ?? "none"], queryFn: () => getPublicRequest(appointmentId as string), enabled: Boolean(appointmentId) && enabled, staleTime: 15_000 });

export function usePublicRequestMutation(appointmentId: string, clinicId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { status: PublicRequest["status"]; patientId: string | null }) => setPublicRequest(appointmentId, v.status, v.patientId),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["publicRequest", appointmentId] }); void qc.invalidateQueries({ queryKey: ["appointments", clinicId] }); void qc.invalidateQueries({ queryKey: ["agendaReports", clinicId] }); void qc.invalidateQueries({ queryKey: ["agendaE2", "history", appointmentId] }); },
  });
}
