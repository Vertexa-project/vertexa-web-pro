import { supabase } from "@/lib/supabase";

/**
 * Quadro #3297: configuração do tutorial "Adicione o Vertexa à sua tela de início" do app do
 * paciente. Recurso temporário: desligar quando o app estiver na App Store e no Google Play.
 */
export interface InstallTutorialPlatformConfig {
  enabled: boolean;
  snoozeDays: number;
  updatedAt: string | null;
  updatedByName: string | null;
  donePatients: number;
  shownPatients: number;
}

interface Row {
  enabled: boolean;
  snooze_days: number;
  updated_at: string | null;
  updated_by_name: string | null;
  done_patients: number | string | null;
  shown_patients: number | string | null;
}

export function toPlatformConfig(row: Row): InstallTutorialPlatformConfig {
  return {
    enabled: row.enabled === true,
    snoozeDays: row.snooze_days,
    updatedAt: row.updated_at,
    updatedByName: row.updated_by_name,
    donePatients: Number(row.done_patients ?? 0),
    shownPatients: Number(row.shown_patients ?? 0),
  };
}

export async function getPlatformInstallTutorialConfig(): Promise<InstallTutorialPlatformConfig> {
  const { data, error } = await supabase.rpc("platform_get_install_tutorial_config");
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as Row | undefined;
  if (!row) throw new Error("config_missing");
  return toPlatformConfig(row);
}

export async function setPlatformInstallTutorialConfig(enabled: boolean, snoozeDays: number): Promise<void> {
  const { error } = await supabase.rpc("platform_set_install_tutorial_config", {
    p_enabled: enabled,
    p_snooze_days: snoozeDays,
  });
  if (error) throw error;
}
