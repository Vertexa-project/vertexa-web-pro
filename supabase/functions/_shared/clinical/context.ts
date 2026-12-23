// Quadro #3428 C10 — o que as funções precisam quando a opção da clínica está ligada: os nomes dos remédios e suplementos
// ativos do paciente (só os nomes saem do banco para a IA). null = opção desligada (ou não deu para ler): tudo como antes.
import { INTERPRETED_TRANSCRIPTION, vocabularyFromNames } from "./transcript.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- serve o cliente do Deno e o falso do teste
type Db = { from: (table: string) => any };

export async function interpretedContext(admin: Db, encounterId: string, clinicId: string, today = new Date()): Promise<{ vocabulary: string[] } | null> {
  const { data: flag } = await admin.from("clinic_features").select("enabled").eq("clinic_id", clinicId).eq("feature_key", INTERPRETED_TRANSCRIPTION).maybeSingle();
  if (flag?.enabled !== true) return null;
  const { data: enc } = await admin.from("clinical_encounters").select("patient_id").eq("id", encounterId).maybeSingle();
  if (!enc?.patient_id) return { vocabulary: [] };
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(today);
  const [meds, supps, patient] = await Promise.all([
    admin.from("med_items").select("name").eq("patient_id", enc.patient_id).eq("status", "active"),
    admin.from("supplements").select("name,starts_on,ends_on").eq("patient_id", enc.patient_id),
    admin.from("patients").select("profiles(full_name)").eq("id", enc.patient_id).maybeSingle(),
  ]);
  const active = ((supps.data ?? []) as Array<{ name: string; starts_on: string | null; ends_on: string | null }>)
    .filter((s) => (!s.starts_on || s.starts_on <= day) && (!s.ends_on || s.ends_on >= day));
  const names = [...((meds.data ?? []) as Array<{ name: string }>), ...active].map((r) => r.name);
  return { vocabulary: vocabularyFromNames(names, patient.data?.profiles?.full_name) };
}
