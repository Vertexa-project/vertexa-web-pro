import { clinicLogoUrl, getMyClinicBrand } from "@/lib/api/clinicBrand";
import type { ReportBrand } from "./primitives";
import { urlToDataUri } from "./images";

let cached: Promise<ReportBrand | null> | null = null;
let cachedAt = 0;

/**
 * Marca da clínica para o cabeçalho dos relatórios individuais. Qualquer falha (sem clínica, sem rede,
 * logo indisponível) devolve null e o relatório sai com a marca Vertexa — nunca quebra a exportação.
 * A mesma leitura vale 1 min (aquecimento e clique usam a mesma; o logo vira data URI uma vez).
 */
export function loadReportBrand(): Promise<ReportBrand | null> {
  if (cached && Date.now() - cachedAt < 60_000) return cached;
  cachedAt = Date.now();
  cached = fetchReportBrand();
  return cached;
}

async function fetchReportBrand(): Promise<ReportBrand | null> {
  try {
    const b = await getMyClinicBrand();
    if (!b) return null;
    if (!b.logoPath && !b.color) return { logoUri: null, color: null, clinicName: b.name };
    return { logoUri: await urlToDataUri(clinicLogoUrl(b.logoPath), { compress: false }), color: b.color, clinicName: b.name };
  } catch {
    return null;
  }
}

/** Esquece a marca lida (troca de logo ou cor nas configurações, testes). */
export function resetReportBrandCache(): void {
  cached = null;
  cachedAt = 0;
}
