// De que dia é a agenda pedida. Puro: sem I/O. Antes só existia a agenda de hoje, e "Minha agenda de amanhã" recebia
// "não há compromissos amanhã" com base nos dados de hoje (Quadro #2660, D293).
import { dayBoundsBR, isoDayBR } from "./context.ts";

export interface AgendaPeriod {
  /** Limites [from, to) em UTC. */
  from: string;
  to: string;
  /** "hoje", "amanhã (24/12)", "de 21/12 a 27/12". Todo número daqui vira fato. */
  label: string;
  /** Mais de um dia: cada linha leva a data. */
  range: boolean;
}

const DAY = 86_400_000;
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const WEEK = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
const WEEK_LABEL = ["no domingo", "na segunda-feira", "na terça-feira", "na quarta-feira", "na quinta-feira", "na sexta-feira", "no sábado"];
const MONTHS = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** O pedido cita um dia ou período? Usado para reconhecer "Tenho consulta amanhã?" como pergunta de agenda. */
export const DAY_WORDS = new RegExp(`\\b(hoje|amanha|ontem|semana|fim de semana|proximos dias|dia \\d{1,2}|\\d{1,2}/\\d{1,2}|${WEEK.join("|")})\\b`);

/** null = o dia citado não existe (31/02). Sem dia citado, vale hoje. */
export function agendaPeriod(message: string, now: number): AgendaPeriod | null {
  const n = norm(message);
  const today = new Date(dayBoundsBR(new Date(now)).from).getTime();
  const iso = isoDayBR(new Date(now));
  const [year, month] = iso.split("-").map(Number);
  const weekday = new Date(`${iso}T12:00:00Z`).getUTCDay();
  const ddmm = (t: number) => { const [, m, d] = isoDayBR(new Date(t)).split("-"); return `${d}/${m}`; };
  const one = (t: number, name?: string): AgendaPeriod => ({
    from: new Date(t).toISOString(), to: new Date(t + DAY).toISOString(), range: false,
    label: t === today ? "hoje" : name ? `${name} (${ddmm(t)})` : `em ${ddmm(t)}`,
  });
  const many = (t: number, days: number): AgendaPeriod => ({
    from: new Date(t).toISOString(), to: new Date(t + days * DAY).toISOString(), range: true, label: `de ${ddmm(t)} a ${ddmm(t + (days - 1) * DAY)}`,
  });
  const date = (d: number, m: number, y: number): number | null => {
    const s = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const t = new Date(`${s}T00:00:00-03:00`).getTime();
    return Number.isNaN(t) || isoDayBR(new Date(t)) !== s ? null : t;
  };

  const full = n.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/);
  const named = n.match(new RegExp(`\\b(\\d{1,2})\\s+de\\s+(${MONTHS.join("|")})(?:\\s+de\\s+(\\d{4}))?\\b`));
  if (full || named) {
    const d = Number((full ?? named)![1]);
    const m = full ? Number(full[2]) : MONTHS.indexOf(named![2]) + 1;
    const y = (full ?? named)![3];
    // Sem ano: o deste ano; se já passou há mais de meio ano, o próximo (janeiro perguntado em dezembro).
    let t = date(d, m, y ? (y.length === 2 ? 2000 + Number(y) : Number(y)) : year);
    if (!y && t !== null && today - t > 183 * DAY) t = date(d, m, year + 1);
    return t === null ? null : one(t);
  }
  const dia = n.match(/\bdia (\d{1,2})\b/);
  if (dia) {
    const d = Number(dia[1]);
    let t = date(d, month, year);
    if (t === null || t < today) t = month === 12 ? date(d, 1, year + 1) : date(d, month + 1, year);
    return t === null ? null : one(t);
  }
  if (/\bdepois de amanha\b/.test(n)) return one(today + 2 * DAY, "depois de amanhã");
  if (/\bamanha\b/.test(n)) return one(today + DAY, "amanhã");
  if (/\b(anteontem|antes de ontem)\b/.test(n)) return one(today - 2 * DAY, "anteontem");
  if (/\bontem\b/.test(n)) return one(today - DAY, "ontem");
  // No domingo, "fim de semana" é o que está acabando.
  if (/\bfim de semana\b/.test(n)) return many(today + (weekday === 0 ? -1 : 6 - weekday) * DAY, 2);
  // A semana vai de domingo a sábado, como na tela Agenda (D296).
  const sunday = today - weekday * DAY;
  // Dia da semana antes de "semana": "sexta da semana que vem" é um dia só.
  const wd = WEEK.findIndex((w) => new RegExp(`\\b${w}s?\\b`).test(n));
  const nextWeek = /\b(proxima semana|semana que vem|outra semana)\b/.test(n);
  const lastWeek = /\bsemana passada\b/.test(n);
  if (wd >= 0) {
    if (nextWeek) return one(sunday + (7 + wd) * DAY, WEEK_LABEL[wd]);
    if (lastWeek) return one(sunday + (wd - 7) * DAY, WEEK_LABEL[wd]);
    if (/\bpassad[ao]\b/.test(n)) return one(today - (((weekday - wd + 6) % 7) + 1) * DAY, WEEK_LABEL[wd]);
    const ahead = (wd - weekday + 7) % 7;
    return one(today + (ahead === 0 && /\b(proxim[ao]|que vem)\b/.test(n) ? 7 : ahead) * DAY, WEEK_LABEL[wd]);
  }
  if (nextWeek) return many(sunday + 7 * DAY, 7);
  if (lastWeek) return many(sunday - 7 * DAY, 7);
  if (/\bsemana\b/.test(n)) return many(sunday, 7);
  if (/\bproxim[ao]s?\b/.test(n)) return many(today, 7);
  return one(today);
}
