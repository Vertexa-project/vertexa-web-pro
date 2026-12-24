// Texto da cartilha que a clínica pode mudar (#3428 C25). Mesma regra do banco (private.guide_text_ok): só texto de leitura; referências, ícones e campos do plano não.
const EDITABLE = new Set(["titulo", "subtitulo", "texto", "texto2", "intro", "destaque", "rodape", "itens", "passos", "legendas", "antes", "depois", "aviso", "nota", "checklist", "faixa", "essenciais_titulo", "conforme_titulo"]);

export interface TextLeaf { path: string; value: string; max: number }
/** Limite para a página da cartilha não estourar: 30% a mais ou 30 letras. */
export const textLimit = (original: string): number => Math.max(Math.ceil(original.length * 1.3), original.length + 30);

export function textLeaves(node: unknown, original: unknown = node, key = "", path = ""): TextLeaf[] {
  if (Array.isArray(node)) return node.flatMap((n, i) => textLeaves(n, (original as unknown[])?.[i], key, `${path}/${i}`));
  if (node && typeof node === "object") return Object.entries(node).flatMap(([k, v]) => textLeaves(v, (original as Record<string, unknown>)?.[k], k, `${path}/${k}`));
  return typeof node === "string" && node !== "" && EDITABLE.has(key) ? [{ path, value: node, max: textLimit(String(original ?? node)) }] : [];
}
export function setLeaf<T>(node: T, path: string, value: string): T {
  const [, head, ...rest] = path.split("/");
  if (head === undefined) return value as unknown as T;
  const next = rest.length ? `/${rest.join("/")}` : "";
  if (Array.isArray(node)) return node.map((n, i) => (i === Number(head) ? setLeaf(n, next, value) : n)) as unknown as T;
  return { ...node, [head]: setLeaf((node as Record<string, unknown>)[head], next, value) };
}
