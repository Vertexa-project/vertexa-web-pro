// Quadro #2569 — Memed: regras puras do prescritor (conselho, dados obrigatórios, ambiente). Sem rede, sem Deno: roda sob Vitest.
export type MemedEnv = "homologacao" | "producao";
export interface MemedConfig { apiKey?: string; secretKey?: string; env: MemedEnv; allowedBoards: string[] | null; cnes: string | null }

export const MEMED_URLS: Record<MemedEnv, { api: string; script: string }> = {
  homologacao: {
    api: "https://integrations.api.memed.com.br/v1",
    script: "https://integrations.memed.com.br/modulos/plataforma.sinapse-prescricao/build/sinapse-prescricao.min.js",
  },
  producao: { api: "https://api.memed.com.br/v1", script: "https://partners.memed.com.br/integration.js" },
};

/** Sem MEMED_ENV (ou valor desconhecido) = homologação: nunca cai em produção por engano. */
export function resolveEnv(raw: string | undefined | null): MemedEnv {
  const v = (raw ?? "").trim().toLowerCase();
  return v === "producao" || v === "produção" || v === "production" || v === "prod" ? "producao" : "homologacao";
}

export function readConfig(get: (k: string) => string | undefined): MemedConfig {
  const boards = (get("MEMED_ALLOWED_BOARDS") ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  return {
    apiKey: get("MEMED_API_KEY") || undefined,
    secretKey: get("MEMED_SECRET_KEY") || undefined,
    env: resolveEnv(get("MEMED_ENV")),
    allowedBoards: boards.length ? boards : null,
    cnes: (get("MEMED_CNES") ?? "").replace(/\D/g, "") || null,
  };
}

export const BOARD_CODES = ["CRM", "CRO", "COREN", "CRMV", "CRF", "CRN", "CREFITO", "CRP", "CRFA", "CREF"] as const;
const UFS = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"];
// cadastro do Vertexa (professionals.type) → conselho, quando o texto do registro não traz a sigla
const TYPE_BOARD: Record<string, string> = { doctor: "CRM", physician: "CRM", nutritionist: "CRN", physiotherapist: "CREFITO", personal_trainer: "CREF" };

export interface Board { code: string | null; number: string | null; uf: string | null }
/** "CRM-SP 123456", "CRM/SP 123456", "CRN-3 000001" (3 = região, não UF), "123456". UF do texto vale; senão a do perfil. */
export function parseBoard(registry: string | null | undefined, type: string | null | undefined, profileUf: string | null | undefined): Board {
  const text = (registry ?? "").toUpperCase();
  const code = BOARD_CODES.find((c) => new RegExp(`\\b${c}\\b`).test(text)) ?? TYPE_BOARD[type ?? ""] ?? null;
  const rest = code ? text.replace(new RegExp(`\\b${code}\\b`), " ") : text;
  const ufInText = (rest.match(/\b([A-Z]{2})\b/g) ?? []).find((u) => UFS.includes(u)) ?? null;
  const groups = rest.match(/\d+/g) ?? [];
  const number = groups.length ? groups.reduce((a, b) => (b.length >= a.length ? b : a)) : null;
  const uf = ufInText ?? (profileUf && UFS.includes(profileUf.toUpperCase()) ? profileUf.toUpperCase() : null);
  return { code: code === "CRFA" ? "CRFa" : code, number, uf };
}

export interface ProfessionalCtx {
  id: string; name: string | null; email: string | null; type: string | null; registry_number: string | null;
  cpf: string | null; birth_date: string | null; council_uf: string | null;
}
export type MissingField = "full_name" | "cpf" | "birth_date" | "council" | "registry_number" | "council_uf";
export interface PrescriberAttrs {
  external_id: string; nome: string; sobrenome: string; cpf: string; email?: string; data_nascimento: string;
  board: { board_code: string; board_number: string; board_state: string };
}
export type BuildResult = { ok: true; attrs: PrescriberAttrs } | { ok: false; missing: MissingField[] };

function brDate(iso: string | null): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
}

/** Confere o que a Memed exige (CPF, nascimento, conselho/número/UF, nome e sobrenome) ANTES de qualquer chamada de rede. */
export function buildPrescriber(p: ProfessionalCtx): BuildResult {
  const missing: MissingField[] = [];
  const parts = (p.name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) missing.push("full_name");
  const cpf = (p.cpf ?? "").replace(/\D/g, "");
  if (cpf.length !== 11) missing.push("cpf");
  const birth = brDate(p.birth_date);
  if (!birth) missing.push("birth_date");
  const b = parseBoard(p.registry_number, p.type, p.council_uf);
  if (!b.code) missing.push("council");
  if (!b.number) missing.push("registry_number");
  if (!b.uf) missing.push("council_uf");
  if (missing.length || !b.code || !b.number || !b.uf || !birth) return { ok: false, missing };
  const email = (p.email ?? "").trim();
  return {
    ok: true,
    attrs: {
      external_id: p.id, nome: parts[0], sobrenome: parts.slice(1).join(" "), cpf, ...(email ? { email } : {}), data_nascimento: birth,
      board: { board_code: b.code, board_number: b.number, board_state: b.uf },
    },
  };
}

/** Quem pode prescrever é decisão do negócio: sem MEMED_ALLOWED_BOARDS, qualquer conselho reconhecido pela Memed. */
export function boardAllowed(code: string, allowed: string[] | null): boolean {
  return !allowed || allowed.includes(code.toUpperCase());
}
