// Pedido de exames a partir de modelos (#2660 E3): regras puras. O servidor (exam_* no Postgres) é a autoridade; aqui ficam
// rótulos, conversões de CID/orientações para texto editável, busca no catálogo, validação para mensagem amigável.
export interface ExamCid { code: string; label: string }

/** Um exame do pedido, já com a justificativa deste paciente (editável antes de emitir). */
export interface ExamBlock {
  templateId: string | null;
  title: string;
  requests: string;
  justification: string;
  cids: ExamCid[];
  orientations: string[];
}

/** Bloco como o PDF e a tela do documento emitido leem (vindo de doc_exam_blocks). */
export interface IssuedExamBlock { position: number; title: string; requests: string; justification: string; cids: ExamCid[]; orientations: string[] }

export const MAX_BLOCKS = 15;
export const MAX_JUSTIFICATION = 2000;
export const MIN_JUSTIFICATION = 10;
const CID_RE = /^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/;

/** "E66.3 — Sobrepeso" por linha. */
export const cidsToText = (cids: ExamCid[]): string => cids.map((c) => (c.label ? `${c.code} — ${c.label}` : c.code)).join("\n");
export const cidLine = (cids: ExamCid[]): string => cids.map((c) => (c.label ? `${c.code} — ${c.label}` : c.code)).join("; ");

/** Aceita "E66.3 — Sobrepeso", "E66.3 - Sobrepeso", "e66.3" ou só o código, um por linha (ou separados por ;). */
export function parseCidsText(raw: string): { cids: ExamCid[]; error: string | null } {
  const out: ExamCid[] = [];
  const seen = new Set<string>();
  for (const line of raw.split(/\n|;/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^([A-Za-z][0-9]{2}(?:\.[0-9A-Za-z]{1,4})?)\s*(?:[—–-]\s*(.*))?$/.exec(line);
    const code = m?.[1]?.toUpperCase() ?? "";
    if (!m || !CID_RE.test(code)) return { cids: [], error: `CID não reconhecido: “${line.slice(0, 40)}”. Use o formato E66.3 — Sobrepeso.` };
    if (seen.has(code)) continue;
    seen.add(code);
    out.push({ code, label: (m[2] ?? "").trim().slice(0, 120) });
  }
  if (out.length > 10) return { cids: [], error: "No máximo 10 CIDs por exame." };
  return { cids: out, error: null };
}

/** CID que vale para o exame: o ajuste dele; senão o CID do pedido; senão o que veio do modelo. */
export const effectiveCidsText = (block: { cidsText: string; cidOwn?: boolean }, orderText: string): string => (!block.cidOwn && orderText.trim() ? orderText : block.cidsText);

export const orientationsToText = (o: string[]): string => o.join("\n");
export const parseOrientationsText = (raw: string): string[] => {
  const seen = new Set<string>();
  return raw.split("\n").map((l) => l.replace(/^[\s•\-–*]+/, "").trim()).filter((l) => {
    const k = l.toLowerCase();
    if (!l || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/** Busca no catálogo: título, o que solicita e o que avalia; sem acento nem maiúscula. */
const fold = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export function matchesSearch(t: { title: string; requests: string; evaluates: string | null }, q: string): boolean {
  const needle = fold(q.trim());
  if (!needle) return true;
  const hay = fold(`${t.title} ${t.evaluates ?? ""} ${t.requests}`);
  if (hay.includes(needle)) return true;
  // Siglas que a clínica usa no dia a dia ("ECG", "USG", "TE"…) acham o modelo pelo nome por extenso.
  return Object.entries(EXAM_ACRONYMS).some(([sigla, termo]) => sigla.startsWith(needle) && needle.length >= 2 && hay.includes(termo));
}

const EXAM_ACRONYMS: Record<string, string> = {
  ecg: "eletrocardiograma", eco: "ecocardiograma", ett: "ecocardiograma", usg: "ultrassonografia", us: "ultrassonografia",
  te: "ergometric", tc: "tomografia", rm: "ressonancia", bio: "bioimpedancia", bia: "bioimpedancia", dxa: "dexa",
  mapa: "mapa", holter: "holter", cpet: "ergoespirometria", hemograma: "sangue", checkup: "check-up",
};

export interface BlockErrors { [index: number]: string }
/** Mensagem por exame antes de enviar (o servidor confere de novo). */
export function validateBlocks(blocks: ExamBlock[]): { general: string | null; byIndex: BlockErrors } {
  const byIndex: BlockErrors = {};
  if (blocks.length === 0) return { general: "Escolha ao menos um exame.", byIndex };
  if (blocks.length > MAX_BLOCKS) return { general: `No máximo ${MAX_BLOCKS} exames por pedido.`, byIndex };
  blocks.forEach((b, i) => {
    const j = b.justification.trim();
    if (!b.title.trim()) byIndex[i] = "Dê um nome ao exame.";
    else if (!b.requests.trim()) byIndex[i] = "Escreva o que o exame solicita.";
    else if (j.length < MIN_JUSTIFICATION) byIndex[i] = "Escreva a justificativa clínica deste exame.";
    else if (j.length > MAX_JUSTIFICATION) byIndex[i] = `A justificativa tem até ${MAX_JUSTIFICATION} letras.`;
  });
  const names = blocks.map((b) => b.title.trim().toLowerCase());
  names.forEach((n, i) => { if (!byIndex[i] && names.indexOf(n) !== i) byIndex[i] = "Este exame já está no pedido."; });
  return { general: null, byIndex };
}

/** Texto do pedido para colar no CFM/Memed: igual ao que o servidor guarda no documento. */
export function examRequestText(blocks: Array<Pick<IssuedExamBlock, "title" | "requests" | "justification" | "cids" | "orientations">>): string {
  return blocks.map((b, i) => {
    const parts = [`${i + 1}. ${b.title}\n${b.requests}`, `Justificativa clínica: ${b.justification}`];
    if (b.cids.length) parts.push(`CID-10: ${cidLine(b.cids)}`);
    if (b.orientations.length) parts.push(`Orientações para realização:\n${b.orientations.map((o) => `• ${o}`).join("\n")}`);
    return parts.join("\n\n");
  }).join("\n\n");
}

export const examRequestFilename = (date: string, patientName: string): string =>
  `pedido-de-exames-${fold(patientName).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "paciente"}-${date.slice(0, 10)}`;

const CODE_TEXT: Record<string, string> = {
  REGISTRY_REQUIRED: "Cadastre seu conselho/registro no perfil para emitir pedidos.",
  INVALID_DATE: "O prazo informado não é válido.",
  ENCOUNTER_INVALID: "Esse atendimento não é deste paciente.",
  SESSION_INVALID: "Não foi possível repetir esse pedido. Abra um novo pedido.",
  BLOCK_JUSTIFICATION: "Cada exame precisa de uma justificativa clínica.",
  BLOCK_DUP: "Há dois exames iguais no pedido.",
  BLOCKS_COUNT: `O pedido precisa de 1 a ${MAX_BLOCKS} exames.`,
  CID_FORMAT: "Um CID está fora do formato. Use o formato E66.3 — Sobrepeso.",
  CIDS_COUNT: "No máximo 10 CIDs por exame.",
  LIST_LEN: "Uma orientação passou de 300 letras.",
  LIST_COUNT: "No máximo 20 orientações por exame.",
  PACK_COUNT: `O bloco precisa de 1 a ${MAX_BLOCKS} exames.`,
  PACK_ITEM: "Um exame do bloco não é válido.",
  FORBIDDEN: "Você não tem permissão para isso.",
  forbidden: "Você não tem permissão para isso.",
};

/** Texto de tela para o erro do banco ou da função (dica específica antes do código geral). */
export function examErrorMessage(e: unknown): string {
  const err = e as { message?: string; hint?: string; code?: string } | null;
  const raw = `${err?.hint ?? ""} ${err?.message ?? ""}`;
  for (const [code, text] of Object.entries(CODE_TEXT)) if (raw.includes(code)) return text;
  if (err?.code === "23505" || raw.includes("DUPLICATE")) return "Já existe um modelo com esse nome. Escolha outro nome.";
  if (raw.includes("INVALID_TITLE")) return "Dê um nome ao modelo (até 80 letras).";
  if (raw.includes("INVALID_REQUESTS")) return "Escreva o que o exame solicita (até 2000 letras).";
  if (raw.includes("INVALID_BASE")) return "A justificativa base tem até 2000 letras.";
  if (raw.includes("INVALID_EVALUATES")) return "“O que avalia” tem até 300 letras.";
  if (raw.includes("PLATFORM_READONLY")) return "O modelo da Vertexa não pode ser alterado. Copie para criar o seu.";
  if (raw.includes("TEMPLATE_ARCHIVED")) return "Esse modelo está arquivado. Restaure para continuar.";
  if (raw.includes("NOT_FOUND") || raw.includes("P0002")) return "Esse modelo não está disponível para você.";
  if (raw.includes("sem_acesso")) return "Você não tem acesso clínico a este paciente.";
  return "Não foi possível concluir. Tente novamente.";
}
