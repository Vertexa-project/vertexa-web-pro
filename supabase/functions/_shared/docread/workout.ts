// Treino — leitura DETERMINÍSTICA do texto do PDF (modo demonstração): dias/grupos, exercícios, séries, repetições, carga,
// descanso e observação. Quadro #2114 Entrega 5: fichas divididas em "Treino A/B/C/D", "Dia 1/2" e "Superiores/Inferiores".
// O vínculo do exercício com a biblioteca NÃO é feito aqui (a biblioteca vive no banco): a tela de Conferência liga o nome
// ao catálogo (src/lib/domain/exerciseMatch.ts). Aqui o nome fica como está escrito no documento.
import { foldKeepLength, parseNumberBR } from "./numbers.ts";
import { applyRules } from "./validate.ts";
import type { ReadField, ReadGroup } from "./types.ts";

/** "Treino A", "Ficha B - Costas", "Dia 1: Peito". */
const DAY_RE = /^(?:treino|ficha|dia)\s+([a-f]|\d{1,2})\b\s*[-–—:|]?\s*(.*)$/;
/** "Superiores", "Treino Inferior - Pernas". */
const SPLIT_RE = /^(?:treino\s+|ficha\s+)?(superior(?:es)?|inferior(?:es)?)\b\s*[-–—:|]?\s*(.*)$/;
const SETS_REPS = /(\d{1,2})\s*(?:x|×|series?\s*(?:x|de)|sets?\s*(?:x|de))\s*(\d{1,3})(?:\s*(?:-|–|—|a|ate)\s*(\d{1,3}))?(?:\s*(?:rep|repeticoes|reps))?/;
const LOAD = /(?:^|[^\d])(\d+(?:[.,]\d+)?)\s*kg\b/;
const LOAD_WORD = /carga\s*:?\s*(\d+(?:[.,]\d+)?)\b/;
const REST_KEY = /\b(?:descanso|desc|intervalo|int|pausa)\b\.?\s*:?\s*(?:de\s+)?/;
const REST_LINE = /^(?:descanso|desc|intervalo|int|pausa)\b/;
const GENERAL_REST = /entre (?:as |os )?(?:series|exercicios|todas|todos)|todos os exercicios|em todas/;
const NOTE_KEY = /^(?:obs(?:ervacao|ervacoes)?|nota|dica)\b\.?\s*:?\s*(.*)$/;
const BARE_REST = /^\s*\d{1,3}\s*(?:s|seg\w*|min\w*|"|″|'')\s*$/;
const IGNORE = /^(?:obs|descanso|aquec|alongam|cardio|intervalo|orienta|assinatura|educador|crefito|cref|paciente|nome|data|documento)/;

const clip = (s: string, n = 80) => s.replace(/\s+/g, " ").trim().slice(0, n);
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** "60s", "1 min", "1min30", "1'30", "1:30", "90 seg" → segundos. Sem unidade: número pequeno = minutos (incerto). */
export function parseRest(text: string): { seconds: number; unitGuessed: boolean; bare: number } | null {
  const t = foldKeepLength(text.trim());
  let m = /^(\d{1,2})\s*['′:]\s*(\d{2})\b/.exec(t);
  if (m) return { seconds: Number(m[1]) * 60 + Number(m[2]), unitGuessed: false, bare: Number(m[1]) };
  m = /^(\d{1,3})\s*(?:min|m)[a-z]*\s*(?:e\s*)?(?:(\d{1,2})\s*(?:s|seg\w*)?)?/.exec(t);
  if (m) return { seconds: Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0), unitGuessed: false, bare: Number(m[1]) };
  m = /^(\d{1,3})\s*(?:s|seg\w*|"|″|'')(?![a-z])/.exec(t);
  if (m) return { seconds: Number(m[1]), unitGuessed: false, bare: Number(m[1]) };
  m = /^(\d{1,3})\b/.exec(t);
  if (m) {
    const n = Number(m[1]);
    return { seconds: n <= 10 ? n * 60 : n, unitGuessed: true, bare: n };
  }
  return null;
}

interface DayHead { title: string; subtitle: string | null }

function dayHeading(raw: string, f: string): DayHead | null {
  const dm = DAY_RE.exec(f);
  if (dm) {
    const key = dm[1];
    const kind = f.startsWith("dia") ? "Dia" : "Treino";
    const label = /^[a-f]$/.test(key) ? key.toUpperCase() : key;
    const sub = raw.slice(raw.length - dm[2].length).trim().replace(/^[-–—:|\s]+/, "");
    return { title: `${kind} ${label}`, subtitle: sub || null };
  }
  const sm = SPLIT_RE.exec(f);
  if (sm) {
    const word = sm[1].startsWith("superior") ? "Superiores" : "Inferiores";
    const sub = raw.slice(raw.length - sm[2].length).trim().replace(/^[-–—:|\s]+/, "");
    return { title: word, subtitle: sub || null };
  }
  return null;
}

interface Common { group: string; unit: string | null; required: boolean; source: string; page: number }
interface ExState { k: string; name: string; common: Common; hasRest: boolean; hasNote: boolean }

export function extractWorkout(pages: string[]): { groups: ReadGroup[]; fields: ReadField[]; unrecognized: string[] } {
  const groups: ReadGroup[] = [];
  const fields: ReadField[] = [];
  const unrecognized: string[] = [];
  let cur = -1;
  let ex = 0;
  let last: ExState | null = null;

  const pushRest = (st: ExState, restText: string) => {
    const r = parseRest(restText);
    if (!r || r.seconds <= 0 || r.seconds > 900 || st.hasRest) return;
    st.hasRest = true;
    const opts = r.unitGuessed ? [...new Set([String(r.seconds), String(r.bare)])] : null;
    fields.push({
      ...st.common, key: `${st.k}.rest`, label: `${cap(st.name)} · descanso`, unit: "s", value: String(r.seconds),
      uncertain: r.unitGuessed, reason: r.unitGuessed ? `O documento não diz a unidade do descanso: lemos ${r.seconds} s. Confira.` : null,
      options: opts, confidence: r.unitGuessed ? 0.5 : 0.95,
    });
  };
  const pushNote = (st: ExState, note: string) => {
    const n = note.replace(/\s+/g, " ").trim().replace(/^[-–—:;,.\s]+|[;,\s]+$/g, "");
    if (n.length < 2 || st.hasNote) return;
    st.hasNote = true;
    fields.push({ ...st.common, key: `${st.k}.note`, label: `${cap(st.name)} · observação`, value: n.slice(0, 200), uncertain: false, reason: null, options: null, confidence: 0.95 });
  };

  pages.forEach((p, pi) => {
    for (const rawLine of p.split(/\r?\n/)) {
      const raw = rawLine.trim();
      if (!raw) continue;
      const f = foldKeepLength(raw);
      const head = SETS_REPS.test(f) ? null : dayHeading(raw, f);
      if (head) {
        cur = groups.length;
        ex = 0;
        last = null;
        groups.push({ id: `d${cur}`, title: head.title, subtitle: head.subtitle });
        continue;
      }
      if (cur < 0) continue;
      const body = raw.replace(/^[-–•*·▪]\s*/, "").replace(/^\d+[.)]\s+/, "");
      const fb = foldKeepLength(body);
      const sr = SETS_REPS.exec(fb);
      if (!sr) {
        // continuação do exercício anterior: "Obs: ..." ou "Descanso: 60s" na linha de baixo (nunca a regra geral do treino)
        const nk = NOTE_KEY.exec(fb);
        if (last && nk && !GENERAL_REST.test(fb)) { pushNote(last, body.slice(body.length - nk[1].length)); continue; }
        if (last && REST_LINE.test(fb) && !GENERAL_REST.test(fb)) {
          const km = REST_KEY.exec(fb);
          if (km) { pushRest(last, fb.slice(km.index + km[0].length)); continue; }
        }
        if (IGNORE.test(fb) || fb.length < 4) continue;
        if (unrecognized.length < 10) unrecognized.push(clip(raw));
        last = null;
        continue;
      }
      const after = body.slice(sr.index + sr[0].length);
      const fa = fb.slice(sr.index + sr[0].length);
      let name = body.slice(0, sr.index).replace(/[-–—|:·,\s]+$/, "").trim();
      if (name.length < 2) {
        // "4x10 Supino reto 20 kg": o nome vem depois da série
        name = after.replace(/\(.*$/, "").replace(/\d+(?:[.,]\d+)?\s*kg.*$/i, "").replace(/\b(?:desc|descanso|intervalo|obs)\b.*$/i, "").replace(/^[-–—|:·,\s]+|[-–—|:·,\s]+$/g, "").trim();
      }
      if (name.length < 2) { if (unrecognized.length < 10) unrecognized.push(clip(raw)); last = null; continue; }
      const gid = `d${cur}`, k = `${gid}.e${ex++}`;
      const common: Common = { group: gid, unit: null, required: false, source: clip(raw), page: pi + 1 };
      const st: ExState = { k, name, common, hasRest: false, hasNote: false };
      last = st;
      fields.push({ ...common, key: `${k}.sets`, label: `${cap(name)} · séries`, value: sr[1], uncertain: false, reason: null, options: null, confidence: 0.95 });
      if (sr[3]) {
        const lo = Number(sr[2]), hi = Number(sr[3]);
        const mid = Math.round((lo + hi) / 2);
        const opts = [...new Set([lo, mid, hi])].filter((n) => n >= 1).map(String);
        fields.push({ ...common, key: `${k}.reps`, label: `${cap(name)} · repetições`, value: null, uncertain: true, reason: `O treino traz ${lo}–${hi} repetições: escolha o número.`, options: opts, confidence: 0.5 });
      } else {
        fields.push({ ...common, key: `${k}.reps`, label: `${cap(name)} · repetições`, value: sr[2], uncertain: false, reason: null, options: null, confidence: 0.95 });
      }
      const ld = LOAD.exec(fa) ?? LOAD_WORD.exec(fa);
      const loadN = ld ? parseNumberBR(ld[1]) : null;
      fields.push({ ...common, key: `${k}.load`, label: `${cap(name)} · carga`, unit: "kg", value: loadN != null ? String(loadN).replace(".", ",") : null, uncertain: false, reason: null, options: null, confidence: ld ? 0.95 : 0 });
      // descanso e observação na mesma linha
      const rk = REST_KEY.exec(fa);
      if (rk) pushRest(st, fa.slice(rk.index + rk[0].length));
      const ob = /\bobs(?:ervacao)?\b\.?\s*:?\s*(.+)$/.exec(fa);
      if (ob) pushNote(st, after.slice(after.length - ob[1].length));
      else {
        const par = /\(([^)]*)\)/.exec(after);
        if (par) {
          const inner = foldKeepLength(par[1]);
          const rr = REST_KEY.exec(inner);
          if (rr) pushRest(st, inner.slice(rr.index + rr[0].length));
          else if (BARE_REST.test(inner)) pushRest(st, inner.trim());
          else if (!/^\s*\d+(?:[.,]\d+)?\s*kg\s*$/.test(inner)) pushNote(st, par[1]);
        }
      }
    }
  });
  const withEx = new Set(fields.map((f) => f.group));
  const keep = groups.filter((g) => withEx.has(g.id));
  return { groups: keep, fields: applyRules("treino", fields.filter((f) => f.group && withEx.has(f.group))), unrecognized };
}
