// Quadro #2569 — Memed: chamadas à API (somente servidor). fetch injetável para teste; as chaves nunca saem daqui nem entram em mensagem de erro.
import { MEMED_URLS, type MemedConfig, type PrescriberAttrs } from "./prescriber.ts";

export class MemedError extends Error {
  code: "chave_invalida" | "indisponivel" | "recusou";
  detail?: string;
  constructor(code: "chave_invalida" | "indisponivel" | "recusou", detail?: string) { super(code); this.code = code; this.detail = detail; }
}
type F = typeof fetch;
const HEADERS = { Accept: "application/vnd.api+json", "Content-Type": "application/json", "Cache-Control": "no-cache" };

function url(cfg: MemedConfig, path: string): string {
  const q = `api-key=${encodeURIComponent(cfg.apiKey ?? "")}&secret-key=${encodeURIComponent(cfg.secretKey ?? "")}`;
  return `${MEMED_URLS[cfg.env].api}${path}${path.includes("?") ? "&" : "?"}${q}`;
}
async function call(f: F, method: string, u: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> | null }> {
  let res: Response;
  try { res = await f(u, { method, headers: HEADERS, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new MemedError("indisponivel"); }
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return { status: res.status, json };
}
function detailOf(json: Record<string, unknown> | null): string {
  const e = (json?.errors as { detail?: unknown }[] | undefined)?.[0]?.detail;
  return typeof e === "string" ? e.slice(0, 300) : "";
}
function attrsOf(json: Record<string, unknown> | null): Record<string, unknown> | null {
  return ((json?.data as { attributes?: Record<string, unknown> } | undefined)?.attributes) ?? null;
}
function tokenOf(json: Record<string, unknown> | null): { token: string; status: string | null } | null {
  const a = attrsOf(json);
  return a && typeof a.token === "string" && a.token ? { token: a.token, status: typeof a.status === "string" ? a.status : null } : null;
}
function guard(status: number): void {
  if (status === 401 || status === 403) throw new MemedError("chave_invalida");
  if (status >= 500) throw new MemedError("indisponivel");
}

/** Busca o prescritor (external_id = id do profissional no Vertexa); se não existir, cadastra. Devolve SEMPRE o token mais recente. */
export async function ensurePrescriber(cfg: MemedConfig, f: F, attrs: PrescriberAttrs): Promise<{ token: string; status: string | null; created: boolean }> {
  const got = await call(f, "GET", url(cfg, `/sinapse-prescricao/usuarios/${encodeURIComponent(attrs.external_id)}`));
  guard(got.status);
  if (got.status === 200) {
    const t = tokenOf(got.json);
    if (t) return { ...t, created: false };
    throw new MemedError("recusou", "A Memed não devolveu o token do prescritor.");
  }
  if (got.status !== 404) throw new MemedError("recusou", detailOf(got.json));
  const made = await call(f, "POST", url(cfg, "/sinapse-prescricao/usuarios"), { data: { type: "usuarios", attributes: attrs } });
  guard(made.status);
  const t = tokenOf(made.json);
  if (made.status >= 200 && made.status < 300 && t) return { ...t, created: true };
  // já existe na Memed com outro external_id (cadastro anterior por CPF): reaproveita pelo CPF
  const byCpf = await call(f, "GET", url(cfg, `/sinapse-prescricao/usuarios/${attrs.cpf}`));
  guard(byCpf.status);
  const t2 = byCpf.status === 200 ? tokenOf(byCpf.json) : null;
  if (t2) return { ...t2, created: false };
  throw new MemedError("recusou", detailOf(made.json) || "A Memed recusou o cadastro do prescritor.");
}

export type PdfResult = { state: "denied" } | { state: "unknown" } | { state: "confirmed"; pdf: Uint8Array | null };
const MAX_PDF = 10 * 1024 * 1024;
/** Começa com %PDF- */
export const isPdf = (b: Uint8Array): boolean => b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d;
/** A Memed gera o PDF logo depois da impressão: tenta algumas vezes antes de registrar sem ele. */
export async function confirmAndDownloadPdfRetry(cfg: MemedConfig, f: F, prescriptionId: string, token: string, tries = 3, waitMs = 2000): Promise<PdfResult> {
  let last: PdfResult = { state: "unknown" };
  for (let i = 0; i < tries; i++) {
    last = await confirmAndDownloadPdf(cfg, f, prescriptionId, token);
    if (last.state === "denied" || (last.state === "confirmed" && last.pdf)) return last;
    if (i < tries - 1 && waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
  }
  return last;
}
/** Confirma que a prescrição existe para ESSE prescritor (token dele) e baixa o PDF agora: o link da Memed expira em ~10 min e não é guardado. */
export async function confirmAndDownloadPdf(cfg: MemedConfig, f: F, prescriptionId: string, token: string): Promise<PdfResult> {
  let res: Response;
  try {
    res = await f(`${MEMED_URLS[cfg.env].api}/prescricoes/${encodeURIComponent(prescriptionId)}/url-document/full?token=${encodeURIComponent(token)}`, { method: "GET", headers: { Accept: "application/vnd.api+json" } });
  } catch { return { state: "unknown" }; }
  if (res.status === 401 || res.status === 403 || res.status === 404) return { state: "denied" };
  if (res.status !== 200) return { state: "unknown" };
  type Node = { attributes?: { link?: unknown }; link?: unknown };
  const j = (await res.json().catch(() => null)) as { data?: Node | Node[]; link?: unknown } | null;
  // a Memed devolve data como LISTA ({ data: [{ attributes: { link } }] }); aceita também objeto
  const d = Array.isArray(j?.data) ? j?.data[0] : j?.data;
  const link = [d?.attributes?.link, d?.link, j?.link].find((v): v is string => typeof v === "string");
  if (!link) return { state: "confirmed", pdf: null };
  let host = "";
  try { const u = new URL(link); if (u.protocol !== "https:") return { state: "confirmed", pdf: null }; host = u.hostname; } catch { return { state: "confirmed", pdf: null }; }
  if (!host) return { state: "confirmed", pdf: null };
  try {
    // o link vem da API autenticada da Memed e pode apontar para o armazenamento dela (fora de memed.com.br): vale o conteúdo ser PDF de verdade
    const r = await f(link, { method: "GET" });
    if (r.status !== 200) return { state: "confirmed", pdf: null };
    const buf = new Uint8Array(await r.arrayBuffer());
    return { state: "confirmed", pdf: isPdf(buf) && buf.length <= MAX_PDF ? buf : null };
  } catch { return { state: "confirmed", pdf: null }; }
}
