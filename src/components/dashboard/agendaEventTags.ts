// Marcas em TEXTO do evento da Agenda (situação, local, origem, confirmação, teleconsulta). Na visão Mês o bloco é estreito:
// a teleconsulta vira ícone de vídeo (com title e aria-label) antes do título, para nunca ser cortada; nas demais visões segue em texto.
import { isCanceledSituation, SITUATION_META } from "@/lib/domain/agenda";

export interface AgendaEventProps {
  situation?: keyof typeof SITUATION_META;
  tele?: boolean;
  place?: string;
  origin?: string;
  patientConfirmed?: boolean;
  source?: string;
}

const SPOKEN: Record<string, string> = { "Pelo paciente": "Marcada pelo paciente", "A pedido": "Marcada a pedido do paciente", "Agendado pela página": "Agendada pela página pública", "✓ Paciente confirmou": "Confirmada pelo paciente" };
const VIDEO_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg>';

export function decorateAgendaEvent(el: HTMLElement, title: string, p: AgendaEventProps, viewType: string): void {
  const tags: string[] = [];
  const sit = p.situation;
  if (sit && (sit === "em_consulta" || sit === "realizada" || sit === "faltou" || isCanceledSituation(sit))) tags.push(SITUATION_META[sit].label);
  const tele = Boolean(p.tele);
  const month = viewType === "dayGridMonth";
  if (tele && !month) tags.push("Teleconsulta"); // Semana, Dia e Lista: texto, como antes
  // no local online a teleconsulta já diz tudo, então não repete "(online)"
  if (p.place && !(tele && String(p.place).endsWith("(online)"))) tags.push(String(p.place));
  if (p.origin === "paciente") tags.push("Pelo paciente");
  if (p.origin === "pedido") tags.push("A pedido");
  if (p.origin === "pagina_publica") tags.push("Agendado pela página");
  if (p.origin === "importacao") tags.push("Importada da Doctoralia");
  if (p.patientConfirmed) tags.push("✓ Paciente confirmou");
  const target = el.querySelector(".fc-event-title, .fc-list-event-title");
  if (tele && month && target) {
    const icon = document.createElement("span");
    icon.setAttribute("data-testid", "tele-icon");
    icon.setAttribute("role", "img");
    icon.setAttribute("aria-label", "Teleconsulta");
    icon.setAttribute("title", "Teleconsulta");
    icon.className = "vtx-evt-tele";
    icon.innerHTML = VIDEO_ICON;
    target.insertBefore(icon, target.firstChild); // dentro do título: o corte por reticências vem depois do ícone
  }
  if (tags.length > 0 || (tele && month)) {
    if (tags.length > 0 && target) { const tag = document.createElement("span"); tag.className = "vtx-evt-tag"; tag.textContent = ` · ${tags.join(" · ")}`; target.appendChild(tag); }
    const spoken = [...(tele && month ? ["Teleconsulta"] : []), ...tags].map((t) => SPOKEN[t] ?? t);
    const label = `${title}. ${spoken.join(". ")}`;
    el.setAttribute("aria-label", label);
    el.setAttribute("title", label);
  }
}
