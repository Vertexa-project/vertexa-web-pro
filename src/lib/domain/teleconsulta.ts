/** Teleconsulta (Quadro #2570 E4): sala de vídeo da consulta online. A sala é criada pelo servidor; aqui só o formato e as regras de tela. */
export interface TeleRoom {
  appointment_id: string;
  room: string;
  url: string;
  origin: "auto" | "manual";
  created_at: string;
  /** 30 min antes do início: quando o paciente passa a ver o link no app. */
  opens_at: string;
  situation: string;
}

/** Só aceita o endereço do Jitsi público com o nome de sala gerado pelo servidor (nunca abre outro endereço). */
export const TELE_URL_RE = /^https:\/\/meet\.jit\.si\/vertexa-[0-9a-f]{64}$/;

export const isTeleUrl = (url: string | null | undefined): url is string => Boolean(url && TELE_URL_RE.test(url));

/** Consulta cancelada não tem sala. */
export const teleAllowed = (situation: string) => situation !== "cancelada_profissional" && situation !== "cancelada_paciente";

/** Consulta já passada (realizada ou faltou) não ganha sala nova; quem tem sala continua vendo o link. */
export const teleCanCreate = (situation: string) => teleAllowed(situation) && situation !== "realizada" && situation !== "faltou";

/** Depois de entrar na sala, oferecer "Em consulta" só enquanto a consulta ainda não começou. */
export const offerInProgress = (situation: string) => situation === "agendada" || situation === "confirmada";
