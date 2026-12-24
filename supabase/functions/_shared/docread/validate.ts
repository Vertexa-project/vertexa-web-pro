// Validação PURA dos campos lidos: faixas fisiológicas, formato, conta de conferência e verificação contra o texto.
// Usada na função (lado servidor) e na tela de Conferência (cada edição do profissional passa de novo por aqui).
import { CONFIDENCE_MIN, type DocKind, type ReadField } from "./types.ts";
import { datesInText, fmtNumberBR, parseDateBR, parseNumberBR, stripAccents } from "./numbers.ts";
import { BLOCK_REGIONS, ITEM_TYPES } from "./blocks.ts";

export type Rule =
  | { type: "date" }
  | { type: "num"; lo: number; hi: number; unit: string; integer?: boolean }
  | { type: "time" }
  | { type: "text"; max: number }
  | { type: "enum"; values: readonly string[] }
  /** Faixa de frequência cardíaca: "130" ou "120-140" (bpm, 30 a 230). */
  | { type: "hr" };

const FAT_PCT: [number, number] = [2, 70];

/** Segmentos da bioimpedância (braços, tronco, pernas). */
export const SEGMENTS = [
  { id: "braco_dir", label: "Braço direito" },
  { id: "braco_esq", label: "Braço esquerdo" },
  { id: "tronco", label: "Tronco" },
  { id: "perna_dir", label: "Perna direita" },
  { id: "perna_esq", label: "Perna esquerda" },
] as const;

/** Diferença de IMC (laudo × peso e altura) que já pede conferência. */
export const IMC_TOLERANCE = 0.5;

/** IMC calculado quando o do laudo diverge dele; null = bate (ou falta dado). Nunca substitui o número lido. */
export function imcDivergence(imc: number | null, peso: number | null, alturaCm: number | null): number | null {
  if (imc == null || peso == null || alturaCm == null || alturaCm <= 0) return null;
  const calc = peso / (alturaCm / 100) ** 2;
  return Math.abs(calc - imc) > IMC_TOLERANCE ? Math.round(calc * 10) / 10 : null;
}
export const BIO_RULES: Record<string, Rule> = {
  data: { type: "date" },
  peso: { type: "num", lo: 20, hi: 400, unit: "kg" },
  gordura_pct: { type: "num", lo: FAT_PCT[0], hi: FAT_PCT[1], unit: "%" },
  massa_magra: { type: "num", lo: 10, hi: 200, unit: "kg" },
  massa_muscular: { type: "num", lo: 5, hi: 120, unit: "kg" },
  agua: { type: "num", lo: 10, hi: 120, unit: "L" },
  gordura_visceral: { type: "num", lo: 1, hi: 30, unit: "", integer: true },
  tmb: { type: "num", lo: 500, hi: 5000, unit: "kcal", integer: true },
  cintura: { type: "num", lo: 30, hi: 250, unit: "cm" },
  quadril: { type: "num", lo: 30, hi: 250, unit: "cm" },
  abdomen: { type: "num", lo: 30, hi: 250, unit: "cm" },
  altura: { type: "num", lo: 50, hi: 250, unit: "cm" },
  imc: { type: "num", lo: 8, hi: 90, unit: "" },
  massa_gorda: { type: "num", lo: 1, hi: 250, unit: "kg" },
  ...Object.fromEntries(SEGMENTS.flatMap((s) => [
    [`seg_magra_${s.id}`, { type: "num", lo: 0.3, hi: 100, unit: "kg" } as Rule],
    [`seg_gord_${s.id}`, { type: "num", lo: 0.05, hi: 100, unit: "kg" } as Rule],
  ])),
};

/** Regra de um campo pela chave. Chaves desconhecidas → null (o campo é descartado). */
export function ruleFor(kind: DocKind, key: string): Rule | null {
  if (kind === "bioimpedancia") return BIO_RULES[key] ?? null;
  if (kind === "dieta") {
    if (/^m\d{1,2}\.time$/.test(key)) return { type: "time" };
    if (/^m\d{1,2}(?:o\d{1,2})?\.kcal$/.test(key)) return { type: "num", lo: 20, hi: 3000, unit: "kcal", integer: true };
    if (/^m\d{1,2}(?:o\d{1,2})?\.i\d{1,2}$/.test(key)) return { type: "text", max: 80 };
    return null;
  }
  const item = /^([dw])\d{1,2}\.e\d{1,2}\.([a-z]+)$/.exec(key);
  if (!item) return null;
  const week = item[1] === "w";
  switch (item[2]) {
    case "sets": return { type: "num", lo: 1, hi: 20, unit: "", integer: true };
    case "reps": return { type: "num", lo: 1, hi: 100, unit: "", integer: true };
    // Quadro #2689: faixa de repetições / descanso (máximo) e RIR (mínimo e máximo)
    case "repsmax": return week ? null : { type: "num", lo: 1, hi: 100, unit: "", integer: true };
    case "restmax": return week ? null : { type: "num", lo: 5, hi: 900, unit: "s", integer: true };
    case "rir": case "rirmax": return week ? null : { type: "num", lo: 0, hi: 10, unit: "", integer: true };
    case "pse": return week ? null : { type: "num", lo: 0, hi: 10, unit: "", integer: true };
    case "load": return { type: "num", lo: 0, hi: 500, unit: "kg" };
    case "rest": return week ? null : { type: "num", lo: 5, hi: 900, unit: "s", integer: true };
    case "note": return { type: "text", max: 200 };
    // Quadro #2660: aquecimento, cardio e mobilidade (tipo, tempo, distância, intensidade, frequência cardíaca, região)
    case "tipo": return { type: "enum", values: ITEM_TYPES };
    case "min": return { type: "num", lo: 0.5, hi: 360, unit: "min" };
    case "sec": return { type: "num", lo: 5, hi: 3600, unit: "s", integer: true };
    case "km": return { type: "num", lo: 0.1, hi: 200, unit: "km" };
    case "intensity": return { type: "text", max: 40 };
    case "hr": return { type: "hr" };
    case "region": return { type: "enum", values: BLOCK_REGIONS };
    case "name": return { type: "text", max: 80 };
    case "freq": return week ? { type: "num", lo: 1, hi: 7, unit: "", integer: true } : null;
    default: return null;
  }
  return null;
}

const lim = (n: number) => String(n).replace(".", ",");

/** "7:30", "7h30", "7h" ou "7 horas" → "07:30"/"07:00"; o que não é horário → null. */
export function parseTime(raw: string): string | null {
  const m = /^([01]?\d|2[0-3])\s*(?:[:h]\s*([0-5]\d)|h|hs|horas?)$/i.exec(raw.trim());
  return m ? `${m[1].padStart(2, "0")}:${m[2] ?? "00"}` : null;
}

/** Erro em PT-BR ou null se o valor é aceitável. `today` = AAAA-MM-DD (data do exame não pode ser futura). */
export function validateValue(kind: DocKind, key: string, value: string | null | undefined, required: boolean, today?: string): string | null {
  const rule = ruleFor(kind, key);
  if (!rule) return "Campo desconhecido.";
  const v = (value ?? "").trim();
  if (v === "") return required ? "Preencha este campo." : null;
  switch (rule.type) {
    case "date": {
      const iso = parseDateBR(v);
      if (!iso) return "Data inválida. Use dia/mês/ano.";
      if (today && iso > today) return "A data do exame não pode ser futura.";
      return null;
    }
    case "time":
      return parseTime(v) ? null : "Horário inválido. Use hh:mm.";
    case "text":
      return v.length <= rule.max ? null : `Texto longo demais (máx. ${rule.max}).`;
    case "enum":
      return rule.values.includes(v) ? null : "Escolha uma das opções.";
    case "hr": {
      const m = /^(\d{2,3})(?:\s*[-–]\s*(\d{2,3}))?$/.exec(v);
      if (!m) return "Use um número (130) ou uma faixa (120-140).";
      const lo = Number(m[1]), hi = m[2] ? Number(m[2]) : lo;
      return lo >= 30 && hi <= 230 && lo <= hi ? null : "Fora da faixa esperada (30 a 230 bpm).";
    }
    case "num": {
      const n = parseNumberBR(v, { integer: rule.integer });
      if (n == null) return rule.integer ? "Use um número inteiro." : "Número inválido.";
      if (n < rule.lo || n > rule.hi) return `Fora da faixa esperada (${lim(rule.lo)} a ${lim(rule.hi)}${rule.unit ? " " + rule.unit : ""}).`;
      return null;
    }
  }
}

const REPS_KEY = /^d\d{1,2}\.e\d{1,2}\.reps$/;
const REPS_RANGE = /^(\d{1,3})\s*(?:-|–|—|a|até)\s*(\d{1,3})$/i;

/** Faixa de repetições lida num campo só ("8-10", ou em branco com 8 e 10 nas opções) vira mínimo e máximo: o profissional não escolhe um número que o documento não escolheu. */
export function splitRepRanges(fields: ReadField[]): ReadField[] {
  const keys = new Set(fields.map((f) => f.key));
  return fields.flatMap((f) => {
    if (!REPS_KEY.test(f.key) || keys.has(`${f.key}max`)) return [f];
    const m = REPS_RANGE.exec((f.value ?? "").trim());
    const opts = f.value ? [] : (f.options ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    const pair = m ? [Number(m[1]), Number(m[2])] : opts.length >= 2 ? opts : null;
    if (!pair) return [f];
    const lo = Math.min(...pair), hi = Math.max(...pair);
    const base: ReadField = { ...f, options: null, uncertain: false, reason: null, confidence: Math.max(f.confidence, CONFIDENCE_MIN) };
    if (lo === hi) return [{ ...base, value: String(lo) }];
    return [{ ...base, value: String(lo) }, { ...base, key: `${f.key}max`, label: `${f.label} (máx.)`, value: String(hi) }];
  });
}

/** Aplica as regras a cada campo: fora da faixa, vazio obrigatório ou confiança baixa viram incertos. Não apaga valor. */
export function applyRules(kind: DocKind, fields: ReadField[], today?: string): ReadField[] {
  const out: ReadField[] = [];
  for (const f of fields) {
    if (!ruleFor(kind, f.key)) continue; // chave que o modelo inventou
    const err = validateValue(kind, f.key, f.value, false, today);
    let uncertain = f.uncertain;
    let reason = f.reason;
    if (f.value == null || f.value.trim() === "") {
      if (f.required) { uncertain = true; reason = reason ?? "Não encontrei no documento."; }
    } else if (err) {
      uncertain = true; reason = err;
    } else if (f.confidence < CONFIDENCE_MIN) {
      uncertain = true; reason = reason ?? "Leitura com pouca certeza.";
    } else if (!f.source) {
      uncertain = true; reason = reason ?? "Sem trecho de origem no documento.";
    }
    out.push({ ...f, uncertain, reason: uncertain ? reason : null });
  }
  return out;
}

/** Contas de conferência do laudo: massa magra × % de gordura × peso; massa gorda × % × peso; IMC × peso e altura. Só marca, não muda valor. */
export function crossCheckBio(fields: ReadField[]): ReadField[] {
  const get = (k: string) => parseNumberBR(fields.find((f) => f.key === k)?.value ?? null);
  const peso = get("peso"), fat = get("gordura_pct"), magra = get("massa_magra"), gorda = get("massa_gorda"), imc = get("imc");
  const reasons: Record<string, string> = {};
  const flag = (keys: string[], reason: string) => { for (const k of keys) reasons[k] ??= reason; };
  if (peso != null && fat != null && magra != null && Math.abs(peso * (1 - fat / 100) - magra) > peso * 0.05) {
    flag(["massa_magra", "gordura_pct"], "Massa magra, % de gordura e peso não batem entre si. Confira os três no documento.");
  }
  if (peso != null && fat != null && gorda != null && Math.abs((peso * fat) / 100 - gorda) > peso * 0.05) {
    flag(["massa_gorda"], "Massa gorda, % de gordura e peso não batem entre si. Confira no documento.");
  }
  const calc = imcDivergence(imc, peso, get("altura"));
  if (calc != null) flag(["imc"], `O IMC do laudo não bate com o calculado por peso e altura (${fmtNumberBR(calc, 1)}). Confira.`);
  return fields.map((f) => (reasons[f.key] ? { ...f, uncertain: true, reason: reasons[f.key] } : f));
}

const digits = (s: string) => s.replace(/\D/g, "");

/**
 * "O número vem do documento": quando há texto do arquivo, os dígitos do valor lido pela IA precisam aparecer nele.
 * Valor que a IA "calculou" ou inventou vira incerto.
 */
export function verifyAgainstText(fields: ReadField[], pages: string[]): ReadField[] {
  const hay = stripAccents(pages.join("\n"));
  const compact = hay.replace(/[\s.,]/g, "");
  const dates = new Set(datesInText(hay));
  // horário: compara a HORA ("7h", "7h00", "7:00" e "07:00" são o mesmo horário)
  const times = new Set([...hay.matchAll(/(?<!\d)(\d{1,2}\s*(?:[:h]\s*[0-5]\d(?!\d)|horas?\b|hs?\b))/gi)].map((m) => parseTime(m[1])));
  return fields.map((f) => {
    if (f.value == null || f.value.trim() === "") return f;
    const v = f.value.trim();
    // data: compara o VALOR (o laudo pode escrever 2026.12.08 e a tela mostra 08/12/2026)
    const iso = f.key === "data" ? parseDateBR(v) : null;
    if (iso && dates.size > 0) return dates.has(iso) ? f : { ...f, uncertain: true, reason: "Esta data não aparece no texto do documento. Confira." };
    if (f.key.endsWith(".time") && parseTime(v) && times.has(parseTime(v))) return f;
    const d = digits(v);
    if (d === "") return f; // texto (nome de item) — sem número para conferir
    const present = hay.includes(stripAccents(v)) || compact.includes(d) || (f.key.endsWith(".hr") && (v.match(/\d+/g) ?? []).every((n) => hay.includes(n)));
    return present ? f : { ...f, uncertain: true, reason: "Este número não aparece no texto do documento. Confira." };
  });
}

/** Campo de nome sem nome ("Nome: ______ Início: ___/___/___") é vazio: só traço, underline, ponto ou barra. */
const BLANK_NAME = /^[\s_\-–—.·•/\\*:]*$/;
const NEXT_LABEL = /\s+(?:in[ií]cio|data|objetivo|n[ií]vel|idade|peso|altura|nascimento|profissional|validade|tel\w*|cpf)\s*:.*$/i;

/** Título sem rótulo: "Plano de treino personalizado para Mariana Teste" (dois nomes próprios; "para Ganho de Massa" não casa). */
const TITLE_NAME = /(?:treino|plano|ficha|dieta)[^\n:]{0,40}?\s+para\s+((?!(?:Ganho|Perda|Emagrec|Hipertrof|Inici|Mulher|Homen|Defini|Casa|Academia)[a-zà-ÿ]*)[A-ZÀ-Ý][a-zà-ÿ]+(?:\s+(?:d[aeo]s?\s+)?[A-ZÀ-Ý][a-zà-ÿ]+)+)/;

/** Nome do paciente no documento difere do paciente aberto? Compara o primeiro nome. Campo em branco não gera aviso. */
export function checkPatientName(pages: string[], patientName: string | null | undefined): string | null {
  if (!patientName) return null;
  const text = pages.join("\n");
  const m = /(?:^|\n)\s*(?:nome(?: do paciente)?|paciente|cliente|name)\s*[:-]\s*([^\n\d]{3,60})/i.exec(text);
  const typed = (m ? m[1] : (TITLE_NAME.exec(text.slice(0, 600))?.[1] ?? "")).replace(NEXT_LABEL, "").trim();
  if (!typed) return null;
  if (BLANK_NAME.test(typed) || !/[a-zà-ÿ]/i.test(typed)) return null;
  const doc = stripAccents(typed).trim().split(/\s+/)[0];
  const mine = stripAccents(patientName).trim().split(/\s+/)[0];
  if (!doc || !mine || doc === mine) return null;
  return `O nome no documento (${typed}) é diferente do paciente desta ficha. Confira se é o arquivo certo.`;
}
