// Consultas passadas sem desfecho e realizadas sem prontuário (Quadro #3428). Nada é enviado ao paciente.
import { supabase } from "@/lib/supabase";

export interface PendingAppointment { id: string; patient_id: string; patient_name: string; starts_at: string; encounter_id?: string | null }
export interface PendingOutcomes { enabled: boolean; outcomes: PendingAppointment[]; records: PendingAppointment[] }

export async function getPendingOutcomes(clinicId: string): Promise<PendingOutcomes> {
  const { data, error } = await supabase.rpc("agenda_pending_outcomes", { p_clinic: clinicId });
  if (error) throw error;
  return data as PendingOutcomes;
}
