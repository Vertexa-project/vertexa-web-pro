// Ficha aberta pelo endereço (link, favorito, recarregar): o código da página e os dados do paciente esperavam a identidade
// e o acesso comercial, em fila, e a abertura passava de 3 s (Quadro #3428, D282). Aqui eles começam junto.
// Só adianta leituras que a ficha faria: a tela continua atrás do ProtectedRoute e o banco decide o que cada conta lê.
import { getPatient } from "@/lib/api/patients";
import { isProfileConfirmed } from "@/lib/auth/profileConfirmed";
import { qk } from "@/lib/queryKeys";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import { queryClient } from "@/providers/query-client";

const PATIENT_PATH = /^\/pacientes\/([0-9a-f]{8}-[0-9a-f-]{27})\/?$/i;

export const patientIdFromPath = (pathname: string): string | null => PATIENT_PATH.exec(pathname)?.[1] ?? null;

export async function preloadPatientPage(pathname: string): Promise<void> {
  const id = patientIdFromPath(pathname);
  if (!id || !isSupabaseConfigured) return;
  try {
    const { data } = await supabase.auth.getSession();
    if (!isProfileConfirmed(data.session?.user.id)) return;
    const overview = import("./patientPrefetch").catch(() => null);
    await Promise.all([
      import("@/pages/PatientProfilePage").catch(() => undefined),
      queryClient.prefetchQuery({ queryKey: qk.patient(id), queryFn: () => getPatient(id), retry: false }).then(async () => {
        const patient = queryClient.getQueryData<{ clinic_id?: string | null }>(qk.patient(id));
        if (patient) await (await overview)?.prefetchPatientOverview(id, patient.clinic_id ?? null);
      }),
    ]);
  } catch {
    /* adiantar é só ganho de tempo: a ficha busca de novo sozinha */
  }
}
