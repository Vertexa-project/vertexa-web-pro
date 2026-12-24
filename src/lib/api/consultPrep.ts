import { supabase } from "@/lib/supabase";
import type { PrepData } from "@/lib/domain/consultPrep";

export async function getConsultPrep(patientId: string): Promise<PrepData> {
  const { data, error } = await supabase.rpc("consult_prep", { p_patient: patientId });
  if (error) throw error;
  return data as PrepData;
}

export interface PrepCopy { encounter_id: string; already: boolean; field: string }

/** Acrescenta o preparo no atendimento aberto (ou abre um). O banco não apaga texto nem repete o mesmo preparo. */
export async function copyPrepToRecord(patientId: string, header: string, text: string): Promise<PrepCopy> {
  const { data, error } = await supabase.rpc("clinical_prep_copy", { p_patient: patientId, p_header: header, p_text: text });
  if (error) throw error;
  return data as PrepCopy;
}
