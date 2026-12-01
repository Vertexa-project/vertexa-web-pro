// Tarefa por frase (Quadro #2114 · E6) — parser DETERMINÍSTICO, sem IA. Entende frases simples em português:
//   "ligar para Mariana amanhã" · "cobrar exame da Ana sexta" · "retorno do Bruno em 15 dias"
// Devolve título, trecho do nome do paciente (a busca na clínica é feita depois) e prazo (AAAA-MM-DD, calendário de Brasília).
// Datas só em calendário (sem hora) para não mudar de dia por fuso. Quando não entende o prazo, devolve null (a tela mostra "sem prazo").

export interface PhraseResult {
  /** Título pronto para salvar (a frase sem a parte do prazo, primeira letra maiúscula). */
  title: string;
  /** Nome (ou parte do nome) citado na frase; null quando não há. */
  patientQuery: string | null;
  /** AAAA-MM-DD; null = sem prazo. */
  dueOn: string | null;
  /** Como o prazo foi entendido, para a prévia ("amanhã", "sexta-feira", "em 15 dias"). */
  dueLabel: string | null;
}

const MS_DAY = 86_400_000;
const utcDay = (iso: string): number => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / MS_DAY;
};
const isoOf = (day: number): string => new Date(day * MS_DAY).toISOString().slice(0, 10);
export const addDaysIso = (iso: string, n: number): string => isoOf(utcDay(iso) + n);
const weekdayOf = (iso: string): number => new Date(utcDay(iso) * MS_DAY).getUTCDay(); // 0 = domingo

/** Último dia do mês de `iso`. */
function endOfMonth(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  return isoOf(Date.UTC(y, m, 0) / MS_DAY);
}

/** Soma meses mantendo o dia (ou o último dia do mês quando o dia não existe). */
function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = m - 1 + n;
  const ny = y + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return isoOf(Date.UTC(ny, nm, Math.min(d, last)) / MS_DAY);
}

const validDate = (y: number, m: number, d: number): boolean => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const strip = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const WEEKDAYS: Array<{ re: string; idx: number; label: string }> = [
  { re: "domingo", idx: 0, label: "domingo" },
  { re: "segunda(?:-feira)?", idx: 1, label: "segunda-feira" },
  { re: "terca(?:-feira)?", idx: 2, label: "terça-feira" },
  { re: "quarta(?:-feira)?", idx: 3, label: "quarta-feira" },
  { re: "quinta(?:-feira)?", idx: 4, label: "quinta-feira" },
  { re: "sexta(?:-feira)?", idx: 5, label: "sexta-feira" },
  { re: "sabado", idx: 6, label: "sábado" },
];

interface DueMatch { dueOn: string; label: string; start: number; end: number }

/** Procura o prazo na frase (já sem acento/minúscula, mesmo tamanho do original: ver `foldKeep`). */
function findDue(folded: string, today: string): DueMatch | null {
  const t = (re: RegExp, build: (m: RegExpExecArray) => { dueOn: string; label: string } | null): DueMatch | null => {
    const m = re.exec(folded);
    if (!m) return null;
    const r = build(m);
    return r ? { ...r, start: m.index, end: m.index + m[0].length } : null;
  };
  const nextWeekday = (idx: number): string => {
    let delta = (idx - weekdayOf(today) + 7) % 7;
    if (delta === 0) delta = 7; // "sexta" dita numa sexta = a próxima
    return addDaysIso(today, delta);
  };
  return (
    t(/\bdepois de amanha\b/, () => ({ dueOn: addDaysIso(today, 2), label: "depois de amanhã" })) ||
    t(/\bamanha\b/, () => ({ dueOn: addDaysIso(today, 1), label: "amanhã" })) ||
    t(/\bhoje\b/, () => ({ dueOn: today, label: "hoje" })) ||
    t(/\bem (\d{1,3}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta) (dias?|semanas?|mes(?:es)?)\b/, (m) => {
      const words: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, quinze: 15, vinte: 20, trinta: 30 };
      const n = /^\d+$/.test(m[1]) ? Number(m[1]) : words[m[1]];
      if (!n || n > 365) return null;
      const unit = m[2];
      const dueOn = unit.startsWith("dia") ? addDaysIso(today, n) : unit.startsWith("semana") ? addDaysIso(today, n * 7) : addMonths(today, n);
      return { dueOn, label: `em ${n} ${unit.startsWith("dia") ? (n === 1 ? "dia" : "dias") : unit.startsWith("semana") ? (n === 1 ? "semana" : "semanas") : n === 1 ? "mês" : "meses"}` };
    }) ||
    t(/\b(?:na )?(?:semana que vem|proxima semana)\b/, () => ({ dueOn: addDaysIso(today, 7), label: "semana que vem" })) ||
    t(/\b(?:no )?fim do mes\b/, () => ({ dueOn: endOfMonth(today), label: "fim do mês" })) ||
    t(/\b(?:mes que vem|proximo mes)\b/, () => ({ dueOn: addMonths(today, 1), label: "mês que vem" })) ||
    t(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/, (m) => {
      const d = Number(m[1]);
      const mo = Number(m[2]);
      const [ty] = today.split("-").map(Number);
      let y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : ty;
      if (!validDate(y, mo, d)) return null;
      let iso = isoOf(Date.UTC(y, mo - 1, d) / MS_DAY);
      if (!m[3] && iso < today) { y += 1; if (!validDate(y, mo, d)) return null; iso = isoOf(Date.UTC(y, mo - 1, d) / MS_DAY); }
      return { dueOn: iso, label: iso.split("-").reverse().join("/") };
    }) ||
    t(/\bdia (\d{1,2})\b/, (m) => {
      const d = Number(m[1]);
      const [y, mo] = today.split("-").map(Number);
      if (d < 1 || d > 31) return null;
      for (let k = 0; k < 13; k++) {
        const total = mo - 1 + k;
        const yy = y + Math.floor(total / 12);
        const mm = (total % 12) + 1;
        if (!validDate(yy, mm, d)) continue;
        const iso = isoOf(Date.UTC(yy, mm - 1, d) / MS_DAY);
        if (iso >= today) return { dueOn: iso, label: `dia ${d}` };
      }
      return null;
    }) ||
    (() => {
      for (const w of WEEKDAYS) {
        const r = t(new RegExp(`\\b(?:(?:na|no|proxima|proximo|esta|este) )?${w.re}(?: que vem)?\\b`), () => ({ dueOn: nextWeekday(w.idx), label: w.label }));
        if (r) return r;
      }
      return null;
    })()
  );
}

/** NFD sem marcas combinantes, mas preservando o mapeamento de posições com o texto original. */
function foldKeep(text: string): string {
  // Cada caractere vira UM caractere (sem acento, minúsculo), para as posições valerem no texto original.
  return Array.from(text)
    .map((ch) => {
      const f = ch.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      return f.length === 1 ? f : ch.toLowerCase();
    })
    .join("");
}

const PREPOSITIONS = new Set(["para", "pra", "pro", "da", "do", "de", "com", "ao"]);
const ARTICLES = new Set(["a", "o"]);
const GENERIC = new Set([
  "exame", "exames", "retorno", "consulta", "resultado", "resultados", "paciente", "pedido", "receita", "laudo", "documento", "documentos",
  "foto", "fotos", "treino", "dieta", "plano", "mensagem", "lembrete", "ele", "ela", "eles", "elas", "voce", "mim", "gente", "equipe", "clinica",
  "sangue", "urina", "imagem", "cobranca", "pagamento", "boleto", "orcamento", "atendimento", "agenda", "agendamento", "hoje", "amanha",
]);
const NAME_LINK = new Set(["de", "da", "do", "dos", "das", "e"]);
const STOP_AFTER = new Set(["que", "sobre", "por", "pois", "porque", "se", "quando", "caso", "sem", "antes", "depois", "ate", "no", "na", "nos", "nas", "as", "os", "em", "pelo", "pela"]);

/** Nome citado na frase: primeira(s) palavra(s) depois de "para/da/do/de/com/ao" (e artigo). Prefere palavras com inicial maiúscula. */
export function extractPatientQuery(text: string): string | null {
  const tokens = text.replace(/[,;:!?()"]/g, " ").split(/\s+/).filter(Boolean);
  const candidates: Array<{ name: string; capital: boolean }> = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    const tk = strip(tokens[i]);
    if (!PREPOSITIONS.has(tk)) continue;
    let j = i + 1;
    if (j < tokens.length - 1 && ARTICLES.has(strip(tokens[j]))) j += 1;
    const parts: string[] = [];
    let capital = false;
    for (; j < tokens.length; j++) {
      const raw = tokens[j].replace(/[.]+$/, "");
      const s = strip(raw);
      if (!/^\p{L}[\p{L}'’-]*$/u.test(raw)) break;
      if (parts.length === 0) {
        if (GENERIC.has(s) || STOP_AFTER.has(s) || PREPOSITIONS.has(s)) break;
        if (s.length < 2) break;
      } else {
        if (NAME_LINK.has(s)) {
          const next = tokens[j + 1];
          if (next && /^\p{Lu}/u.test(next)) { parts.push(raw); continue; }
          break;
        }
        if (STOP_AFTER.has(s) || GENERIC.has(s)) break;
      }
      if (/^\p{Lu}/u.test(raw)) capital = true;
      parts.push(raw);
      if (parts.length >= 4) break;
    }
    while (parts.length && NAME_LINK.has(strip(parts[parts.length - 1]))) parts.pop();
    if (parts.length) {
      candidates.push({ name: parts.join(" "), capital });
      i = j - 1; // continua depois do nome já lido ("com Maria da Silva": o "da" é parte do nome)
    }
  }
  if (!candidates.length) return null;
  const capitals = candidates.filter((c) => c.capital);
  return (capitals.length ? capitals[0] : candidates[0]).name;
}

const capitalize = (s: string): string => (s ? s.charAt(0).toLocaleUpperCase("pt-BR") + s.slice(1) : s);

/** Entende a frase. `today` = AAAA-MM-DD de Brasília (vem de todayIsoBR). Frase vazia → título vazio. */
export function parseTaskPhrase(input: string, today: string): PhraseResult {
  const text = input.replace(/\s+/g, " ").trim();
  if (!text) return { title: "", patientQuery: null, dueOn: null, dueLabel: null };
  const folded = foldKeep(text);
  const due = findDue(folded, today);
  const rest = due ? `${text.slice(0, due.start)} ${text.slice(due.end)}` : text;
  const cleaned = rest
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;])/g, "$1")
    .replace(/(?:^|\s)(?:para|pra|no|na|em|ate|até|até o|ate o|de|do|da|pro)\s*$/i, "")
    .replace(/[,.;]+\s*$/, "")
    .trim();
  return {
    title: capitalize(cleaned).slice(0, 140),
    patientQuery: extractPatientQuery(cleaned),
    dueOn: due?.dueOn ?? null,
    dueLabel: due?.label ?? null,
  };
}
