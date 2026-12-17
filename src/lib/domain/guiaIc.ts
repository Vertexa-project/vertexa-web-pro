// Guia de IC no painel (Quadro #3183): nome do arquivo, caminho das ilustrações da biblioteca e texto da mensagem do WhatsApp.
import type { Biblioteca } from "../../../supabase/functions/_shared/guiaIc/types";

/** URL da ilustração da biblioteca (arquivos estáticos do app, sem dado de paciente). Id fora da biblioteca = null. */
export function guiaIlustracaoUrl(lib: Biblioteca, id: string): string | null {
  const il = lib.ilustracoes[id];
  if (!il || !/^[a-z0-9_]+\.(jpg|png)$/.test(il.arquivo)) return null;
  return `/biblioteca/ic/${il.arquivo}`;
}

const slug = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function guiaFileName(patientName: string, version: number): string {
  const p = slug(patientName);
  return `guia-insuficiencia-cardiaca${p ? `-${p}` : ""}-v${version}.pdf`;
}

export function guiaWhatsappMessage(patientName: string): string {
  const first = patientName.trim().split(/\s+/)[0];
  return `${first ? `Olá, ${first}! ` : "Olá! "}Segue o seu guia sobre insuficiência cardíaca, com o seu plano individual. Anexe o arquivo baixado a esta conversa.`;
}
