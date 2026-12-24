import { supabase } from "@/lib/supabase";
import type { MonthSummary } from "@/lib/domain/monthSummary";

export async function getMonthSummary(clinicId: string, period: string): Promise<MonthSummary> {
  const { data, error } = await supabase.rpc("fin_month_summary", { p_clinic: clinicId, p_period: period });
  if (error) throw error;
  return data as MonthSummary;
}
