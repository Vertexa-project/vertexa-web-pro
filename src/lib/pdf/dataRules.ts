/**
 * Regras de dado dos PDFs (guia do redesign, seção 05, Quadro #3180). Módulo PURO: sem React, sem
 * rede, sem relógio. Só compressImageForPdf toca o navegador (canvas) e cai para a imagem original
 * quando o canvas não existe (testes, servidor).
 *
 *  - validateWeighings   pesagem validada / inconsistente / duplicada e a variação validada
 *  - coverage            "média · N de M dias" e a marca "indicativo" abaixo de 50%
 *  - vriDisplay          VRI nunca "Alta" com cobertura abaixo de 30%
 *  - isBlank / present   campo vazio some (nada de "—", "undefined", "null", "1 × — — —")
 *  - docCode             código estável VTX-xxxxxxxx por documento
 *  - fmt*                formatadores pt-BR (unidade menor e separada do número)
 *  - cleanGenerated      texto gerado: VertexAI, sem emoji e sem travessão
 *  - compressImageForPdf fotos: 1600 px no maior lado, JPEG 80
 */

// ============================================================================ campo vazio
const DASHES = /^[\s\u2014\u2013\u2012\u2212-]+$/;
/** "1 × — — —", "3 x --", "× —": série sem dado nenhum. */
const EMPTY_SERIES = /^[\d\s]*[×xX]\s*([\u2014\u2013-]\s*)+$/;
const PLACEHOLDER_TEXTS = [/^calorias n[ãa]o calculadas\.?$/i, /^n\/?a$/i, /^undefined$/i, /^null$/i, /^nan$/i];

/** true para null, undefined, texto vazio ou só espaços, traços soltos ("—", "-"), "undefined", "null", NaN e séries "1 × — — —". */
export function isBlank(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  if (typeof v === "number") return !Number.isFinite(v);
  if (typeof v === "boolean") return false;
  if (Array.isArray(v)) return v.every(isBlank);
  if (typeof v !== "string") return false;
  const t = v.trim();
  if (t === "") return true;
  if (DASHES.test(t) || EMPTY_SERIES.test(t)) return true;
  return PLACEHOLDER_TEXTS.some((re) => re.test(t));
}
/** Inverso de isBlank, como type guard. */
export function present<T>(v: T | null | undefined): v is T {
  return !isBlank(v);
}
/** Texto aparado, ou null quando vazio. */
export function clean(v: unknown): string | null {
  return isBlank(v) ? null : String(v).trim();
}
/** Junta só as partes preenchidas ("CRM-SP 123 · RQE 45"). Devolve null se nenhuma sobrar. */
export function joinPresent(parts: ReadonlyArray<unknown>, sep = " · "): string | null {
  const ok = parts.filter(present).map((p) => String(p).trim());
  return ok.length ? ok.join(sep) : null;
}

const EMOJI = /[\p{Extended_Pictographic}\u200d\ufe0f]/gu;
/**
 * Texto gerado para o PDF: "Vertexa IA" vira "VertexAI", sem emoji e sem travessão (— e – viram vírgula
 * entre palavras e hífen em intervalos), sem "undefined"/"null" soltos.
 */
export function cleanGenerated(text: string): string {
  return text
    .replace(/Vertexa\s+IA\b/gi, "VertexAI")
    .replace(EMOJI, "")
    .replace(/(\d)\s*[\u2014\u2013]\s*(\d)/g, "$1-$2")
    .replace(/\s+[\u2014\u2013]\s+/g, ", ")
    .replace(/[\u2014\u2013]/g, "-")
    .replace(/\b(undefined|null)\b/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

// ============================================================================ validação de pesagem
export type WeighingStatus = "validado" | "inconsistente" | "duplicado" | "clinica";

export interface WeighingInput {
  /** Dia do registro (AAAA-MM-DD ou ISO; vale a parte da data). */
  date: string;
  weight: number;
  /** "assessment" = avaliação clínica (ponto de referência, fora da sequência validada). */
  source?: "app" | "assessment" | string | null;
}
export interface WeighingResult<T extends WeighingInput = WeighingInput> {
  input: T;
  date: string;
  weight: number;
  status: WeighingStatus;
  /** Motivo curto para tag e tabela; null quando validado. */
  reason: string | null;
}
export interface WeighingValidation<T extends WeighingInput = WeighingInput> {
  /** Todas as pesagens em ordem de data, com status e motivo. */
  items: WeighingResult<T>[];
  validated: WeighingResult<T>[];
  inconsistent: WeighingResult<T>[];
  duplicates: WeighingResult<T>[];
  clinical: WeighingResult<T>[];
  /** Peso inicial: avaliação clínica do período; senão a 1ª validada. */
  start: { weight: number; date: string; origin: "avaliacao" | "primeira_validada" } | null;
  /** Último peso validado (ou avaliação clínica mais recente, se for posterior). */
  current: { weight: number; date: string } | null;
  /** current - start, só com validados. null quando há 1 ponto ou nenhum. */
  delta: number | null;
  deltaPct: number | null;
}

const SALTO_MAX = 0.05; // 5% contra a última validada
const RITMO_MAX = 0.15; // kg por dia

const dayKey = (s: string): string => s.slice(0, 10);
const dayNum = (s: string): number => {
  const [y, m, d] = dayKey(s).split("-").map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / 86400000;
};
const kgText = (n: number): string => Math.abs(n).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * Regra do guia, antes de qualquer variação, ritmo ou meta. Para cada pesagem em ordem de data:
 *   ult = última pesagem VALIDADA; dias = max(dif em dias, 1); salto = |peso - ult.peso| / ult.peso
 *   salto > 5% e |dif| / dias > 0,15 kg/dia  => inconsistente (fora da curva)
 *   (só essa regra, como no guia: sem critério extra de "volta à linha"; Quadro #3180 D232)
 *   mesma data e mesmo peso que a validada anterior, ou pesagem do app no dia de uma avaliação coerente => duplicado (vale a avaliação)
 *   senão => validado
 * A 1ª pesagem é validada. Avaliação clínica (source "assessment") passa pelas MESMAS regras, na mesma série e na ordem da data,
 * contra a última pesagem aceita: se destoa (salto > 5% e > 0,15 kg/dia), vira inconsistente e sai da curva e da
 * variação, mesmo sendo avaliação, e não vira a referência da próxima (que então volta à tendência sem ser marcada). Se é coerente, fica
 * como ponto de referência (status "clinica") e a próxima pesagem compara com ela. A 1ª avaliação ou pesagem do período é a base da série. `period` limita as pesagens e a escolha da avaliação inicial.
 */
export function validateWeighings<T extends WeighingInput>(raw: readonly T[], period?: { from?: string | null; to?: string | null }): WeighingValidation<T> {
  const from = period?.from ? dayKey(period.from) : null;
  const to = period?.to ? dayKey(period.to) : null;
  const inRange = raw.filter((w) => Number.isFinite(w.weight) && (!from || dayKey(w.date) >= from) && (!to || dayKey(w.date) <= to));
  // Ordem de data; no mesmo dia a avaliação clínica vem antes da pesagem do app (vale a avaliação, se for coerente); depois, a ordem recebida (sort estável).
  const sorted = inRange
    .map((w, i) => ({ w, i }))
    .sort((a, b) => dayKey(a.w.date).localeCompare(dayKey(b.w.date)) || Number(b.w.source === "assessment") - Number(a.w.source === "assessment") || a.i - b.i)
    .map((x) => x.w);


  const items: WeighingResult<T>[] = [];
  let ult: WeighingResult<T> | null = null;
  for (let idx = 0; idx < sorted.length; idx++) {
    const w = sorted[idx]!;
    const base = { input: w, date: dayKey(w.date), weight: w.weight };
    const clinical = w.source === "assessment";
    if (!ult) {
      // O 1º ponto (pesagem ou avaliação) é a base da série: tudo o que vem depois é comparado com ele.
      const r: WeighingResult<T> = { ...base, status: clinical ? "clinica" : "validado", reason: null };
      items.push(r);
      ult = r;
      continue;
    }
    const diff = w.weight - ult.weight;
    const dias = Math.max(dayNum(w.date) - dayNum(ult.date), 1);
    const salto = Math.abs(diff) / ult.weight;
    const fastJump = salto > SALTO_MAX && Math.abs(diff) / dias > RITMO_MAX;
    if (fastJump) {
      const quando = dayNum(w.date) === dayNum(ult.date) ? "no mesmo dia" : `em ${dias} d`;
      items.push({ ...base, status: "inconsistente", reason: `${diff > 0 ? "+" : "\u2212"}${kgText(diff)} kg ${quando} contra a última pesagem validada` });
    } else if (clinical) {
      // Avaliação coerente: entra na MESMA série (a próxima pesagem compara com ela). O status segue "clinica" (ponto de referência).
      const r: WeighingResult<T> = { ...base, status: "clinica", reason: null };
      items.push(r);
      ult = r;
    } else if (dayKey(w.date) === ult.date && (w.weight === ult.weight || ult.status === "clinica")) {
      items.push({ ...base, status: "duplicado", reason: ult.status === "clinica" ? "Já há avaliação clínica no dia" : "Mesmo peso já registrado no dia" });
    } else {
      const r: WeighingResult<T> = { ...base, status: "validado", reason: null };
      items.push(r);
      ult = r;
    }
  }

  const validated = items.filter((r) => r.status === "validado");
  const clinical = items.filter((r) => r.status === "clinica");
  const first = clinical[0] ?? null;
  const start: WeighingValidation<T>["start"] = first
    ? { weight: first.weight, date: first.date, origin: "avaliacao" }
    : validated[0]
      ? { weight: validated[0].weight, date: validated[0].date, origin: "primeira_validada" }
      : null;
  const refs = [...validated, ...clinical].sort((a, b) => a.date.localeCompare(b.date));
  const last = refs[refs.length - 1] ?? null;
  const current = last ? { weight: last.weight, date: last.date } : null;
  const comparable = start && current && refs.length >= 2;
  const delta = comparable ? Math.round((current.weight - start.weight) * 100) / 100 : null;
  const deltaPct = delta !== null && start ? Math.round((delta / start.weight) * 10000) / 100 : null;

  return {
    items,
    validated,
    inconsistent: items.filter((r) => r.status === "inconsistente"),
    duplicates: items.filter((r) => r.status === "duplicado"),
    clinical,
    start,
    current,
    delta,
    deltaPct,
  };
}

// ============================================================================ cobertura
export interface Coverage {
  daysWith: number;
  days: number;
  /** 0 a 1. */
  ratio: number;
  /** "2,3 L · 11 de 91 dias" (com a média) ou "11 de 91 dias". */
  text: string;
  /** Cobertura abaixo de 50%: o número é só indicativo. */
  indicative: boolean;
}
/** Dias corridos do período, inclusive nas duas pontas (AAAA-MM-DD). 0 se inválido. */
export function periodDays(from: string, to: string): number {
  const a = dayNum(from);
  const b = dayNum(to);
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? Math.round(b - a) + 1 : 0;
}
/** cobertura = dias com registro / dias do período. `average` já formatado (com unidade) entra antes do denominador. */
export function coverage(daysWith: number, days: number, average?: string | null): Coverage {
  const total = Math.max(0, Math.round(days));
  const withRec = Math.min(Math.max(0, Math.round(daysWith)), total || Math.max(0, Math.round(daysWith)));
  const ratio = total > 0 ? withRec / total : 0;
  const frac = `${withRec} de ${total} ${total === 1 ? "dia" : "dias"}`;
  return { daysWith: withRec, days: total, ratio, text: present(average) ? `${String(average).trim()} · ${frac}` : frac, indicative: ratio < 0.5 };
}

// ============================================================================ VRI
export interface VriDisplay {
  /** Número do VRI como texto, ou null sem pontuação. */
  scoreText: string | null;
  /** "Alta", "Moderada"...; null quando a cobertura não sustenta o nível (abaixo de 30%) ou ele não existe. */
  levelLabel: string | null;
  /** "indicativo" quando a cobertura (dias com registro) está abaixo de 50%. */
  tag: "indicativo" | null;
  /** brand = destaque (nível alto confiável); neutral = cinza. */
  tone: "brand" | "neutral";
  /** Nível escondido por cobertura abaixo de 30%. */
  downgraded: boolean;
  /** "11 de 91 dias com registro", sempre que a cobertura for conhecida; null sem ela. */
  coverageText: string | null;
}
const VRI_LABEL: Record<string, string> = { alta: "Alta", moderada: "Moderada", baixa: "Baixa", risco: "Risco", inativo: "Inativo" };
/** "11 de 91 dias com registro" (singular com 1 dia). */
export function coverageLabel(c: Pick<Coverage, "daysWith" | "days">): string {
  return `${c.daysWith} de ${c.days} ${c.days === 1 ? "dia" : "dias"} com registro`;
}
/**
 * Regra do guia para o VRI (Ernani: 92 com 12% de cobertura): o número nunca aparece sozinho.
 *  - sempre mostra a cobertura em texto ("N de M dias com registro", `coverageText`);
 *  - cobertura abaixo de 30%: sem nível (nem Alta, Média ou Baixa), só o número e a tag "indicativo";
 *  - de 30% a menos de 50%: nível e tag "indicativo";
 *  - 50% ou mais: nível, sem tag.
 * `coverage` é a cobertura real (dias com registro no período; ver `coverage()`). Aceita também a porcentagem de 0 a 100
 * (sem texto de dias); null/undefined = cobertura desconhecida, sem ajuste.
 */
export function vriDisplay(score: number | null | undefined, level: string | null | undefined, cov: Pick<Coverage, "daysWith" | "days"> | number | null | undefined): VriDisplay {
  const scoreText = score === null || score === undefined || !Number.isFinite(score) ? null : String(Math.round(score));
  const key = (level ?? "").toLowerCase();
  const label = VRI_LABEL[key] ?? null;
  const obj = cov !== null && cov !== undefined && typeof cov === "object" ? cov : null;
  const pct = obj ? (obj.days > 0 ? (obj.daysWith / obj.days) * 100 : 0) : typeof cov === "number" && Number.isFinite(cov) ? cov : null;
  const low = pct !== null && pct < 30;
  const weak = pct !== null && pct < 50;
  const downgraded = low && scoreText !== null;
  return {
    scoreText,
    levelLabel: downgraded ? null : label,
    tag: weak && scoreText !== null ? "indicativo" : null,
    tone: !downgraded && (key === "alta" || key === "moderada") ? "brand" : "neutral",
    downgraded,
    coverageText: obj ? coverageLabel(obj) : null,
  };
}

/**
 * Cobertura real do período para o VRI: dias DISTINTOS com qualquer registro (peso, hidratação, sono, treino, suplemento, atividade no app)
 * entre `from` e `to` (inclusive), contra os dias corridos do período. Datas fora do período e repetidas no mesmo dia não contam.
 */
export function recordCoverage(dates: ReadonlyArray<string | null | undefined>, from: string, to: string): Coverage {
  const a = brtDay(from);
  const b = brtDay(to);
  const days = new Set<string>();
  for (const d of dates) {
    const k = d ? brtDay(d) : "";
    if (k && k >= a && k <= b) days.add(k);
  }
  return coverage(days.size, periodDays(a, b));
}

// ============================================================================ código do documento
const ALPHABET = "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // sem I e O
function hash64(s: string): [number, number] {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return [h1 >>> 0, h2 >>> 0];
}
const stable = (v: unknown): string => (v && typeof v === "object" ? JSON.stringify(v, Object.keys(v as object).sort()) : String(v));
/**
 * Código VTX-xxxxxxxx (8 caracteres), estável por documento. Com um hash hexadecimal (ex.: content_hash) usa os
 * 8 primeiros caracteres; com outro id ou objeto, deriva de um hash do conteúdo. Mesma entrada, mesmo código.
 */
export function docCode(seed: unknown): string {
  const s = stable(seed ?? "");
  if (/^[0-9a-f]{8,}$/i.test(s)) return `VTX-${s.slice(0, 8).toUpperCase()}`;
  const [a, b] = hash64(s);
  let out = "";
  let n = a;
  for (let i = 0; i < 8; i++) {
    if (i === 4) n = b;
    out += ALPHABET[n % ALPHABET.length];
    n = Math.floor(n / ALPHABET.length);
  }
  return `VTX-${out}`;
}

// ============================================================================ formatadores pt-BR
const MINUS = "\u2212";
/** 78.9 -> "78,9"; null, NaN -> null. */
export function fmtNumber(n: number | null | undefined, digits = 1): string | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  return n.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
/** Número e unidade separados: o PDF desenha a unidade menor e cinza ao lado. null sem número. */
export function numUnit(n: number | null | undefined, unit: string, digits = 1): { value: string; unit: string } | null {
  const v = fmtNumber(n, digits);
  return v === null ? null : { value: v, unit };
}
/** Variação com sinal: +3,0 / −2,0 (sinal de menos verdadeiro). null sem número; 0 vira "0,0". */
export function fmtDelta(n: number | null | undefined, digits = 1): string | null {
  const v = fmtNumber(n === null || n === undefined ? n : Math.abs(n), digits);
  if (v === null) return null;
  const sign = (n as number) > 0 ? "+" : (n as number) < 0 ? MINUS : "";
  return `${sign}${v}`;
}
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const parts = (iso: string): { y: string; m: number; d: string } | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? { y: m[1]!, m: Number(m[2]), d: m[3]! } : null;
};
/** Data civil de um instante, em Brasília (AAAA-MM-DD). Texto só com data passa direto. */
export function brtDay(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
/** "16/12/2026". Vazio devolve null. */
export function fmtDateBR(iso: string | null | undefined): string | null {
  const p = iso ? parts(brtDay(iso)) : null;
  return p ? `${p.d}/${String(p.m).padStart(2, "0")}/${p.y}` : null;
}
/** "16/12". */
export function fmtDayMonth(iso: string | null | undefined): string | null {
  const p = iso ? parts(brtDay(iso)) : null;
  return p ? `${p.d}/${String(p.m).padStart(2, "0")}` : null;
}
/** "15 dez 2026" (chip de data do topo). */
export function fmtDateChip(iso: string | null | undefined): string | null {
  const p = iso ? parts(brtDay(iso)) : null;
  return p ? `${Number(p.d)} ${MESES[p.m - 1]} ${p.y}` : null;
}
/** "16/12/2026 às 09:15" em Brasília; só com data (sem hora) devolve a data. */
export function fmtDateTimeBR(iso: string | null | undefined): string | null {
  if (!iso) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return fmtDateBR(iso);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${fmtDateBR(iso)} às ${hm}`;
}
/** "01 / 06" (paginação). */
export function fmtPage(page: number, total: number): string {
  const p = (n: number) => String(Math.max(0, Math.trunc(n))).padStart(2, "0");
  return `${p(page)} / ${p(total)}`;
}
/** Iniciais para o quadrado do topo: "Dra. Juliana Santiago" -> "JS". */
export function initialsOf(name: string | null | undefined): string {
  const words = (name ?? "").replace(/\b(dra?|dr\(a\)|prof|profa)\.?\s/gi, "").split(/\s+/).filter((w) => /\p{L}/u.test(w));
  if (words.length === 0) return "";
  const pick = words.length === 1 ? [words[0]!] : [words[0]!, words[words.length - 1]!];
  return pick.map((w) => (w.match(/\p{L}/u)?.[0] ?? "").toUpperCase()).join("");
}

// ============================================================================ fotos
export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_JPEG_QUALITY = 0.8;
/** Tamanho final mantendo a proporção; nunca amplia. */
export function fitWithin(w: number, h: number, max = PHOTO_MAX_SIDE): { width: number; height: number } {
  const big = Math.max(w, h);
  if (!(big > max)) return { width: Math.round(w), height: Math.round(h) };
  const k = max / big;
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}
/** Maior lado do logo no PDF (sai com ~20 pt): acima disso só pesa, porque o pdfkit reabre e recomprime PNG com transparência em TODA página. */
export const LOGO_MAX_SIDE = 256;
/** Logo: só diminui, em PNG, mantendo a transparência. Sem canvas ou com erro devolve o original. */
export async function shrinkLogoForPdf(blob: Blob, max = LOGO_MAX_SIDE): Promise<Blob> {
  try {
    if (typeof document === "undefined" || typeof createImageBitmap !== "function") return blob;
    const bmp = await createImageBitmap(blob);
    if (Math.max(bmp.width, bmp.height) <= max) return blob;
    const { width, height } = fitWithin(bmp.width, bmp.height, max);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return blob;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, width, height);
    bmp.close?.();
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    return out && out.size > 0 ? out : blob;
  } catch {
    return blob;
  }
}
/**
 * No navegador: redimensiona para 1600 px no maior lado e recodifica em JPEG 80 (canvas), com fundo branco.
 * Um relatório com fotos de celular cai de dezenas de MB para menos de 1 MB. Sem canvas, ou se der erro, ou se o
 * resultado ficar maior que o original, devolve a imagem original (nunca derruba o relatório).
 */
export async function compressImageForPdf(blob: Blob, opts: { maxSide?: number; quality?: number } = {}): Promise<Blob> {
  const maxSide = opts.maxSide ?? PHOTO_MAX_SIDE;
  const quality = opts.quality ?? PHOTO_JPEG_QUALITY;
  try {
    if (typeof document === "undefined" || typeof createImageBitmap !== "function" || !/^image\/(jpe?g|png|webp|heic|heif|gif|bmp)/i.test(blob.type || "image/jpeg")) return blob;
    const bmp = await createImageBitmap(blob);
    const { width, height } = fitWithin(bmp.width, bmp.height, maxSide);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return blob;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bmp, 0, 0, width, height);
    bmp.close?.();
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    return out && out.size > 0 && out.size < blob.size ? out : blob;
  } catch {
    return blob;
  }
}

// ============================================================================ derivados da série de peso (Quadro #3180, partes 2 a 4)
/** Motivo curto para a coluna "Motivo" da tabela de peso: "−9,0 kg · 29 d" ou "−9,0 kg · mesmo dia"; duplicada = "duplicado". */
export function shortWeighingReason(r: Pick<WeighingResult, "status" | "reason">): string | null {
  if (r.status === "duplicado") return "duplicado";
  if (!r.reason) return null;
  const m = /^([+\u2212-][\d.,]+ kg) (no mesmo dia|em (\d+) d)/.exec(r.reason);
  if (!m) return r.reason;
  return `${m[1]} · ${m[3] ? `${m[3]} d` : "mesmo dia"}`;
}

/** Ritmo médio em kg/semana entre o peso inicial e o atual validados. null com menos de 7 dias entre eles ou sem variação. */
export function weeklyPace(v: Pick<WeighingValidation, "start" | "current" | "delta">): { perWeek: number; weeks: number; from: string; to: string } | null {
  if (!v.start || !v.current || v.delta === null) return null;
  const days = dayNum(v.current.date) - dayNum(v.start.date);
  if (!(days >= 7)) return null;
  return { perWeek: Math.round((v.delta / days) * 7 * 100) / 100, weeks: Math.round(days / 7), from: v.start.date, to: v.current.date };
}

/** Qualidade dos dados de peso: pesagens usadas no cálculo (validadas e avaliações) sobre o total registrado. null sem registro. */
export function weighingQuality(v: Pick<WeighingValidation, "items" | "validated" | "clinical" | "inconsistent" | "duplicates">): { used: number; total: number; inconsistent: number; duplicates: number } | null {
  const total = v.items.length;
  if (total === 0) return null;
  return { used: v.validated.length + v.clinical.length, total, inconsistent: v.inconsistent.length, duplicates: v.duplicates.length };
}

/** Massa gorda e massa livre de gordura a partir do peso e do % de gordura da avaliação (1 casa). null sem os dois ou fora de 0 a 100. */
export function bodyComposition(weightKg: number | null | undefined, fatPct: number | null | undefined): { fatKg: number; leanKg: number; fatPct: number } | null {
  if (weightKg == null || fatPct == null || !Number.isFinite(weightKg) || !Number.isFinite(fatPct) || weightKg <= 0 || fatPct < 0 || fatPct > 100) return null;
  const fatKg = Math.round(((weightKg * fatPct) / 100) * 10) / 10;
  return { fatKg, leanKg: Math.round((weightKg - fatKg) * 10) / 10, fatPct };
}

/** Dias entre as duas datas (AAAA-MM-DD ou ISO), sem sinal. */
export function daysBetween(a: string, b: string): number {
  return Math.abs(Math.round(dayNum(a) - dayNum(b)));
}

/**
 * Nota do protocolo de foto. Antes e depois só comparam com o mesmo protocolo; quando as duas fotos estão a menos de 7 dias uma da outra,
 * diz isso (o guia: "as fotos depois foram tiradas 2 dias após as antes e ainda não mostram evolução real").
 */
export function photoProtocolNote(beforeDate?: string | null, afterDate?: string | null): string {
  const base = "Protocolo para a próxima foto: mesmo lugar e luz, celular na altura do umbigo a 2 m, corpo inteiro no quadro, sem zoom e sem print de tela.";
  if (!beforeDate || !afterDate) return base;
  const d = daysBetween(beforeDate, afterDate);
  if (d >= 7) return base;
  return `${base} As fotos "depois" foram tiradas ${d === 0 ? "no mesmo dia das" : `${d} ${d === 1 ? "dia" : "dias"} após as`} "antes" e ainda não mostram evolução real.`;
}

/** Dias corridos de um texto "dd/mm/aaaa – dd/mm/aaaa" (período dos relatórios); null se não houver as duas datas. */
export function periodLabelDays(label: string | null | undefined): number | null {
  const m = /(\d{2})\/(\d{2})\/(\d{4})\D+(\d{2})\/(\d{2})\/(\d{4})/.exec(label ?? "");
  if (!m) return null;
  const n = periodDays(`${m[3]}-${m[2]}-${m[1]}`, `${m[6]}-${m[5]}-${m[4]}`);
  return n > 0 ? n : null;
}

/** Número sem zeros à toa: 117 -> "117", 117,5 -> "117,5", 0,18 -> "0,18" (até `digits` casas). null sem número. */
export function fmtCompact(n: number | null | undefined, digits = 1): string | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  return n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: digits });
}

/** Até `k` itens espalhados por igual, sempre com o primeiro e o último (rótulos do degrau e da linha de sinal sem poluir). */
export function sampleEven<T>(items: readonly T[], k: number): T[] {
  if (k <= 0) return [];
  if (items.length <= k) return [...items];
  if (k === 1) return [items[items.length - 1]!];
  return Array.from({ length: k }, (_, i) => items[Math.round((i * (items.length - 1)) / (k - 1))]!);
}

/** Aviso quando fotos com data não carregaram (link vencido, sem permissão, rede): o profissional precisa saber que o PDF saiu incompleto. null quando todas vieram. */
export function missingPhotosNote(slots: ReadonlyArray<{ uri: string | null; hasDate: boolean }>): string | null {
  const missing = slots.filter((s) => s.hasDate && !s.uri).length;
  if (missing === 0) return null;
  const que = missing === 1 ? "1 foto com data não carregou" : `${missing} fotos com data não carregaram`;
  return `${que} neste PDF. Gere o relatório de novo; se continuar, reenvie a foto no app antes de entregar ao paciente.`;
}

// ============================================================================ avisos de dado do problemas.csv (Quadro #3180)
/**
 * Problema "Relatório diz sem execuções, mas a recuperação muscular registra treinos" (problemas.csv, P1 Treino): quando o período não tem
 * nenhuma execução de treino e a recuperação muscular tem treinos dentro do período, o relatório avisa que pode ser falha de sincronização.
 */
export function trainingSyncNote(executions: number, recoveryDates: ReadonlyArray<string | null | undefined>, from: string, to: string): string | null {
  if (executions > 0) return null;
  const inside = recoveryDates.map((d) => (d ? brtDay(d) : "")).filter((d) => d && d >= from && d <= to).sort();
  if (inside.length === 0) return null;
  const a = fmtDateBR(inside[0]);
  const b = fmtDateBR(inside[inside.length - 1]);
  return `Execuções de treino não aparecem no período, mas o mapa de recuperação registra treinos ${a === b ? `em ${a}` : `entre ${a} e ${b}`}. Vale conferir a sincronização no app antes da próxima consulta.`;
}

export interface PlanMeal {
  time: string;
  name: string;
  calories: number | null;
}
/**
 * Problema "Plano importado com refeições repetidas ou sem calorias" (problemas.csv, P1 Dieta): as opções de uma mesma refeição foram lidas como
 * refeições separadas. Aponta refeição repetida pelo nome e refeição sem calorias; o total diário só vale com todas as refeições calculadas.
 */
export function planImportIssues(meals: readonly PlanMeal[]): { repeated: string[]; withoutCalories: number; totalKcal: number | null; message: string | null } {
  const seen = new Map<string, number>();
  for (const m of meals) {
    const k = m.name.trim().toLowerCase();
    if (k) seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  const repeated = [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => meals.find((m) => m.name.trim().toLowerCase() === k)!.name);
  const withoutCalories = meals.filter((m) => !(m.calories != null && m.calories > 0)).length;
  const totalKcal = meals.length > 0 && withoutCalories === 0 && repeated.length === 0 ? Math.round(meals.reduce((a, m) => a + (m.calories ?? 0), 0)) : null;
  const parts: string[] = [];
  if (repeated.length) parts.push(`${repeated.length === 1 ? "a refeição" : "as refeições"} ${repeated.join(", ")} ${repeated.length === 1 ? "aparece repetida" : "aparecem repetidas"} (as opções de uma mesma refeição podem ter sido lidas como refeições separadas)`);
  if (withoutCalories) parts.push(`${withoutCalories} ${withoutCalories === 1 ? "refeição está sem calorias" : "refeições estão sem calorias"}`);
  return { repeated, withoutCalories, totalKcal, message: parts.length ? `Revise o plano alimentar importado: ${parts.join("; ")}. O total diário só aparece com todas as refeições calculadas.` : null };
}


export type GoalState = "sem_meta" | "falta" | "atingida" | "conferir";
export interface GoalStatus {
  state: GoalState;
  /** kg que faltam (sempre positivo) quando state = "falta". */
  remaining: number | null;
  /** "perda" ou "ganho", pela posição da meta contra o peso inicial (senão pelo objetivo). */
  direction: "perda" | "ganho";
  /** Aviso para revisão interna quando a meta marcada como atingida não faz sentido para o objetivo. */
  note: string | null;
}
const LOSS = /emagrec|perda de peso|perder|reduz|redu[cç][aã]o de (peso|gordura)|defini[cç][aã]o/i;
const GAIN = /ganh|ga[a-z]ho|hipertrof|massa (magra|muscular)|\bmassa\b|\bbulking\b/i;
/**
 * Meta de peso contra o objetivo (problemas.csv: "Meta marcada como atingida", 3 casos: Melhora de composição corporal ×2 e Ganho de massa).
 * A direção vem da meta contra o peso inicial (meta abaixo do inicial = perda); sem inicial, do objetivo. "atingida" só vale quando o objetivo é de
 * peso na mesma direção (emagrecimento); para composição corporal ou ganho de massa o peso sozinho não prova a meta e o status vira "conferir",
 * com o aviso de revisão e sem a palavra "atingida".
 */
export function goalProgress(input: { objective?: string | null; start?: number | null; current?: number | null; target?: number | null }): GoalStatus {
  const { objective, start, current, target } = input;
  const objText = (objective ?? "").trim();
  const dirByStart = start != null && target != null && Math.abs(target - start) > 0.05 ? (target < start ? "perda" : "ganho") : null;
  const dirByObjective = GAIN.test(objText) && !LOSS.test(objText) ? "ganho" : "perda";
  const direction = dirByStart ?? dirByObjective;
  if (target == null || current == null || !Number.isFinite(target) || !Number.isFinite(current)) return { state: "sem_meta", remaining: null, direction, note: null };
  const reached = direction === "perda" ? current <= target + 0.05 : current >= target - 0.05;
  if (!reached) return { state: "falta", remaining: Math.round(Math.abs(current - target) * 10) / 10, direction, note: null };
  const weightObjective = objText === "" || (LOSS.test(objText) && direction === "perda") || (GAIN.test(objText) && direction === "ganho" && /peso/i.test(objText));
  if (weightObjective) return { state: "atingida", remaining: null, direction, note: null };
  return { state: "conferir", remaining: null, direction, note: `Confira se a meta de peso faz sentido para o objetivo "${objText}" antes de enviar ao paciente.` };
}

/**
 * Problema "Método da avaliação não informado" (problemas.csv): o % de gordura sem o método (bioimpedância, DEXA, dobras) não pode ser comparado com
 * a próxima medida. Devolve o aviso e se a variação em p.p. entre a primeira e a última avaliação é comparável (mesmo método, informado).
 */
export function fatMethodCheck(assessments: ReadonlyArray<{ body_fat_pct?: number | string | null; method?: string | null }>): { comparable: boolean; note: string | null } {
  const withFat = assessments.filter((a) => a.body_fat_pct != null && a.body_fat_pct !== "");
  const missing = withFat.some((a) => isBlank(a.method));
  const methods = new Set(withFat.map((a) => String(a.method ?? "").trim().toLowerCase()).filter(Boolean));
  const note = missing ? "Método da avaliação não informado: sem o método (bioimpedância, DEXA, dobras) o % de gordura não pode ser comparado com a próxima medida." : methods.size > 1 ? "As avaliações usam métodos diferentes: o % de gordura não é comparável entre elas." : null;
  return { comparable: withFat.length >= 2 && !missing && methods.size === 1, note };
}

/**
 * Problema "VRI 70 com adesão semanal 0% ou dias sem interação" (problemas.csv, 6 casos): índice alto sem comportamento registrado. A fórmula é do
 * backend; no PDF o índice sai marcado e com o aviso de revisão. Vale quando o VRI é 60 ou mais e a adesão semanal é 0% (ou não há dia com registro).
 */
export function vriIncoherenceNote(score: number | null | undefined, weeklyRate: number | null | undefined, cov?: { daysWith: number } | null): string | null {
  if (score == null || !Number.isFinite(score) || score < 60) return null;
  const noWeekly = weeklyRate != null && Number.isFinite(weeklyRate) && weeklyRate <= 0;
  const noDays = cov != null && cov.daysWith <= 0;
  if (!noWeekly && !noDays) return null;
  return `VRI ${Math.round(score)} com ${noDays ? "nenhum dia com registro" : "adesão semanal de 0%"}: o índice parece alto para o comportamento registrado. Revisar antes de enviar ao paciente.`;
}

/** Sessão de treino com mais de 3 horas: provável sessão esquecida aberta no app (problemas.csv). */
export const LONG_SESSION_MIN = 180;
export function isForgottenSession(durationMin: number | null | undefined): boolean {
  return durationMin != null && Number.isFinite(durationMin) && durationMin > LONG_SESSION_MIN;
}
/** Média de duração sem as sessões esquecidas abertas; null sem sessões válidas. */
export function averageSessionMinutes(durations: ReadonlyArray<number | null | undefined>): number | null {
  const ok = durations.filter((d): d is number => d != null && Number.isFinite(d) && !isForgottenSession(d));
  return ok.length ? Math.round(ok.reduce((a, b) => a + b, 0) / ok.length) : null;
}

// ============================================================================ planos (Quadro #3180, parte 3)
export interface WorkoutReviewExercise {
  name: string;
  sets: number | null;
  reps: number | string | null;
  load_kg: number | null;
  rest_seconds: number | null;
  /** Aquecimento, cardio e mobilidade não têm séries nem carga obrigatórias. */
  block?: boolean;
}
const hasReps = (r: number | string | null): boolean => r != null && String(r).trim() !== "";
/**
 * Pontos a revisar do treino antes de enviar, mostrados ao profissional em Enviar ao paciente, nunca no PDF (problemas.csv, 10 arquivos "Pontos a revisar antes de enviar"):
 *  - exercício sem séries e sem repetições;
 *  - nome começando em minúscula ou terminando em "…": primeira letra cortada na importação ("gachamento até banco alto, c…");
 *  - instrução de carga ou intervalo colada no nome ("Carga: 60-70% da força máxima. Intervalo: 90 segundos.");
 *  - pausa de 1 a 19 s (provável digitação, como o descanso "12");
 *  - carga e intervalo vazios em todos os exercícios.
 * A carga em branco sozinha NÃO é problema: fica em branco para o paciente anotar.
 */
export function workoutReviewIssues(days: ReadonlyArray<{ exercises: readonly WorkoutReviewExercise[] }>): string[] {
  const out: string[] = [];
  const all = days.flatMap((d) => d.exercises).filter((e) => !e.block);
  for (const e of all) {
    const name = e.name.trim();
    if (!name) continue;
    const noSeries = (e.sets == null || e.sets <= 0) && !hasReps(e.reps);
    if (/^(carga|intervalo|descanso)\b/i.test(name) || /\b(carga|intervalo)\s*:/i.test(name)) out.push(`${name}: instrução de carga ou intervalo no lugar do nome do exercício`);
    else if (/^[a-zà-ú]/.test(name) || name.endsWith("…")) out.push(`"${name}": primeira letra cortada na importação`);
    else if (noSeries) out.push(`${name}: séries e repetições vazias`);
    if (e.rest_seconds != null && e.rest_seconds > 0 && e.rest_seconds < 20) out.push(`${name}: pausa de ${e.rest_seconds} s parece erro de digitação`);
  }
  if (all.length > 0 && all.every((e) => !(e.load_kg != null && e.load_kg > 0) && !(e.rest_seconds != null && e.rest_seconds > 0))) out.push("Carga e intervalo vazios em todos os exercícios");
  return out;
}

/** Séries por semana de cada grupo muscular: soma das séries dos exercícios do plano, cada sessão uma vez por semana. Ordem do maior para o menor. */
export function weeklySetsByGroup(days: ReadonlyArray<{ exercises: ReadonlyArray<{ sets: number | null; groups?: readonly string[] | null }> }>): Array<{ group: string; sets: number }> {
  const m = new Map<string, number>();
  for (const d of days)
    for (const e of d.exercises) {
      const s = e.sets != null && e.sets > 0 ? e.sets : 0;
      if (!s) continue;
      for (const g of e.groups ?? []) if (g.trim()) m.set(g, (m.get(g) ?? 0) + s);
    }
  return [...m.entries()].map(([group, sets]) => ({ group, sets })).sort((a, b) => b.sets - a.sets || a.group.localeCompare(b.group));
}

/** Faixa de energia por refeição e do dia: menor e maior kcal entre a refeição e as opções (a soma das menores e das maiores). null sem refeição com kcal. */
export function mealEnergyRange(meals: ReadonlyArray<{ calories: number | null; options?: ReadonlyArray<{ calories: number | null }> | null }>): { perMeal: Array<{ min: number; max: number } | null>; dayMin: number | null; dayMax: number | null } {
  const perMeal = meals.map((m) => {
    const vals = [m.calories, ...(m.options ?? []).map((o) => o.calories)].filter((v): v is number => v != null && Number.isFinite(v) && v > 0);
    return vals.length ? { min: Math.min(...vals), max: Math.max(...vals) } : null;
  });
  const ok = perMeal.filter((p): p is { min: number; max: number } => p !== null);
  return { perMeal, dayMin: ok.length ? Math.round(ok.reduce((a, p) => a + p.min, 0)) : null, dayMax: ok.length ? Math.round(ok.reduce((a, p) => a + p.max, 0)) : null };
}

/** Código curto das opções de cada refeição: "B1", "B2"... pela inicial do nome; inicial repetida entre refeições usa a próxima letra livre. */
export function optionCodes(mealNames: ReadonlyArray<string | null | undefined>): string[] {
  const used = new Set<string>();
  return mealNames.map((n, i) => {
    const letters = (n ?? "").toUpperCase().normalize("NFD").replace(/[^A-Z]/g, "");
    const pick = [...letters].find((l) => !used.has(l)) ?? String.fromCharCode(65 + (i % 26));
    used.add(pick);
    return pick;
  });
}

// ============================================================================ documentos clínicos (Quadro #3180, parte 4)
/** Idade em anos completos na data de referência (AAAA-MM-DD ou ISO). null sem nascimento válido ou com nascimento depois da referência. */
export function ageYears(birthIso: string | null | undefined, refIso: string | null | undefined): number | null {
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthIso ?? "");
  const r = /^(\d{4})-(\d{2})-(\d{2})/.exec(brtDay(refIso ?? "") || "");
  if (!b || !r) return null;
  const by = Number(b[1]), bm = Number(b[2]), bd = Number(b[3]);
  const ry = Number(r[1]), rm = Number(r[2]), rd = Number(r[3]);
  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) age -= 1;
  return age >= 0 ? age : null;
}
/** "22 anos" / "1 ano"; null sem idade. */
export function ageLabel(age: number | null): string | null {
  return age === null ? null : `${age} ${age === 1 ? "ano" : "anos"}`;
}
/**
 * Problema "Conferir data de nascimento de pacientes de teste" (guia, P3 Cadastro): nascimento no futuro, depois da emissão, com mais de 120 anos
 * ou em data de preenchimento padrão (01/01/1900, 01/01/1970, 31/12/1899) não é impresso como se fosse real: o documento avisa para conferir o cadastro.
 */
export function birthDateIssue(birthIso: string | null | undefined, refIso: string | null | undefined): string | null {
  if (!birthIso) return null;
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthIso);
  if (!b) return "Data de nascimento inválida no cadastro: confira antes de imprimir.";
  const age = ageYears(birthIso, refIso);
  const placeholder = ["1900-01-01", "1970-01-01", "1899-12-31"].includes(`${b[1]}-${b[2]}-${b[3]}`);
  if (age === null || age > 120 || placeholder) return "Data de nascimento fora do esperado no cadastro: confira antes de imprimir.";
  return null;
}

/** Código do documento em grupos de 4 (hash do conteúdo): "73f8 fa11 d162 f34a". null sem hexadecimal suficiente. */
export function hashGroups(hash: string | null | undefined, groups = 4): string | null {
  const h = (hash ?? "").replace(/[^0-9a-f]/gi, "").toLowerCase();
  if (h.length < groups * 4) return null;
  return Array.from({ length: groups }, (_, i) => h.slice(i * 4, i * 4 + 4)).join(" ");
}

/** Parágrafos do tipo "Rótulo: texto" viram linhas rotuladas (relatório clínico: Evolução, Conduta); o resto fica como parágrafo sem rótulo. */
export function labeledParagraphs(text: string): Array<{ label: string | null; text: string }> {
  return text
    .split(/\n[ \t]*\n+/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean)
    .map((p) => {
      const m = /^([A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-Za-zÀ-ÿ ]{2,24}):\s+(.+)$/u.exec(p);
      return m ? { label: m[1]!.trim(), text: m[2]! } : { label: null, text: p };
    });
}

/** "calculado em dd/mm/aaaa" do VRI (instante do snapshot, no dia de Brasília); null sem data. */
export function vriDateText(calculatedAt: string | null | undefined): string | null {
  const d = calculatedAt ? new Date(calculatedAt) : null;
  return d && !Number.isNaN(d.getTime()) ? `calculado em ${d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : null;
}
